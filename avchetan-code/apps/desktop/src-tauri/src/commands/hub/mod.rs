//! The built-in Home Hub (ADR-0024): runs the server program as a child process, restarts it
//! after a crash, and stops it by closing its stdin. The webview decides what the hub should
//! do (hub.json); this module only keeps the process in that state.

mod config;
mod data;
mod encryption;
mod old_data;
mod process;
mod program;

use std::collections::VecDeque;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Instant;

use tauri::State;

use crate::error::{CommandError, CommandResult};
pub use config::{HubConfig, HubStatus, Phase};
pub use data::HubBackup;
use data::{has_entries, io_failed, remove_if_present};
pub use encryption::{DataState, DATA_KEY_SECRET};
pub use old_data::OldHubData;

/// The keychain entry holding the hub's sync token. The desktop app's own copy is `sync:token`.
pub const TOKEN_SECRET: &str = "hub:server:token";
/// The keychain entry holding the hub's X25519 secret key (ADR-0035), made here on the first
/// start and only ever passed to the hub process; the webview can't read it (secrets.rs).
pub const KEY_SECRET: &str = "hub:server:key";
const CONFIG_FILE: &str = "hub.json";
const DATA_FOLDER: &str = "pglite-data";
/// The hub's own device keeps its copy here, beside the data, never in it (ADR-0021, v0.7.0).
/// A restore or an import gives the hub a new data epoch, and the device then starts it again.
const SERVER_DEVICE_FILE: &str = "server-device.db";
const BACKUP_FOLDER: &str = "backups";
/// Left by an import until the hub has started with a new data epoch (sync-protocol.md).
const RESET_EPOCH_MARKER: &str = "reset-data-epoch";

struct Inner {
    config: HubConfig,
    phase: Phase,
    child: Option<Child>,
    stdin: Option<ChildStdin>,
    /// Bumped on every start and stop, so threads of an older process leave it alone.
    generation: u64,
    started_at: Option<Instant>,
    restarts: u32,
    quick_crashes: u32,
    error: Option<&'static str>,
    /// How the hub said its data is kept; None until it says.
    data_state: Option<DataState>,
    logs: VecDeque<String>,
    /// The hub's announcement on the local network while it runs (§15).
    announcement: Option<crate::mdns::Announcement>,
}

impl Inner {
    /// The hub answered that it listens.
    fn mark_running(&mut self, dir: &Path) {
        self.phase = Phase::Running;
        // Phones on this network can find it now, without Tailscale.
        self.announcement = crate::mdns::Announcement::register(self.config.port);
        // The hub has its new data epoch by now (it's set before it listens).
        crate::error::warn_on_err(
            "clear epoch marker",
            remove_if_present(&dir.join(RESET_EPOCH_MARKER)),
        );
    }
}

#[derive(Clone)]
pub struct HubState {
    dir: PathBuf,
    inner: Arc<Mutex<Inner>>,
    /// Held for a whole settings change, import or restore, so one can't run in the middle of
    /// another (an import while a new setting starts the hub on the same folder).
    operations: Arc<Mutex<()>>,
}

impl HubState {
    /// `dir` is `<app data>/hub`. A missing or unreadable hub.json means the hub is off.
    pub fn load(dir: PathBuf) -> Self {
        let config = fs::read_to_string(dir.join(CONFIG_FILE))
            .ok()
            .and_then(|text| serde_json::from_str::<HubConfig>(&text).ok())
            .filter(|config| config.validate().is_ok())
            .unwrap_or_default();
        data::remove_partial_import(&dir.join(DATA_FOLDER));
        Self {
            dir,
            inner: Arc::new(Mutex::new(Inner {
                config,
                phase: Phase::Off,
                child: None,
                stdin: None,
                generation: 0,
                started_at: None,
                restarts: 0,
                quick_crashes: 0,
                error: None,
                data_state: None,
                logs: VecDeque::new(),
                announcement: None,
            })),
            operations: Arc::new(Mutex::new(())),
        }
    }

    fn one_operation(&self) -> MutexGuard<'_, ()> {
        self.operations
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        // A panic while holding the lock leaves plain data behind; keep using it.
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// The port of the hub this app runs, when it is turned on: the webview may reach it on
    /// this PC's loopback address (commands/http.rs).
    pub fn serving_port(&self) -> Option<u16> {
        let inner = self.lock();
        inner.config.enabled.then_some(inner.config.port)
    }

    fn data_dir(&self) -> PathBuf {
        self.dir.join(DATA_FOLDER)
    }

    /// At app start: run the hub if it was left on.
    pub fn start_if_enabled(&self) {
        if self.lock().config.enabled {
            self.start(false);
        }
    }

    fn status(&self) -> HubStatus {
        let inner = self.lock();
        HubStatus {
            phase: inner.phase,
            config: inner.config.clone(),
            data_folder: self.data_dir().to_string_lossy().into_owned(),
            has_data: has_entries(&self.data_dir()),
            restarts: inner.restarts,
            error: inner.error,
            data: inner.data_state.clone(),
            logs: inner.logs.iter().cloned().collect(),
        }
    }

    fn configure(&self, config: HubConfig) -> CommandResult<()> {
        config.validate()?;
        let _operation = self.one_operation();
        fs::create_dir_all(&self.dir).map_err(io_failed("hub_config_failed"))?;
        let text = serde_json::to_string_pretty(&config)
            .map_err(|error| CommandError::new("hub_config_failed", error.to_string()))?;
        fs::write(self.dir.join(CONFIG_FILE), text).map_err(io_failed("hub_config_failed"))?;
        self.stop();
        let enabled = config.enabled;
        self.lock().config = config;
        if enabled {
            self.start(false);
        }
        Ok(())
    }
}

/// After Windows is reinstalled the key to this PC's database is gone, and so is the hub's. The
/// recovery key that opens the one opens the other, so a hub that waited for it starts then.
pub fn retry_after_unlock(app: &tauri::AppHandle) {
    use tauri::{Listener, Manager};
    let handle = app.clone();
    app.listen(crate::commands::db::READY_EVENT, move |_| {
        handle.state::<HubState>().retry_if_locked();
    });
}

#[tauri::command]
pub fn hub_status(state: State<'_, HubState>) -> HubStatus {
    state.status()
}

#[tauri::command(async)]
pub fn hub_configure(state: State<'_, HubState>, config: HubConfig) -> CommandResult<HubStatus> {
    state.configure(config)?;
    Ok(state.status())
}

#[tauri::command(async)]
pub fn hub_import_data(
    state: State<'_, HubState>,
    source: String,
    recovery_key: Option<String>,
) -> CommandResult<HubStatus> {
    state.import(Path::new(&source), recovery_key.as_deref())?;
    Ok(state.status())
}

/// The hub's data is locked: its key opened with the recovery key typed in.
#[tauri::command(async)]
pub fn hub_unlock(state: State<'_, HubState>, recovery_key: String) -> CommandResult<HubStatus> {
    state.unlock(&recovery_key)?;
    Ok(state.status())
}

/// The data folders earlier restores moved aside.
#[tauri::command(async)]
pub fn hub_old_data_list(state: State<'_, HubState>) -> CommandResult<Vec<OldHubData>> {
    state.old_data()
}

#[tauri::command(async)]
pub fn hub_old_data_delete(state: State<'_, HubState>, name: String) -> CommandResult<()> {
    state.delete_old_data(&name)
}

#[tauri::command(async)]
pub fn hub_backup_list(state: State<'_, HubState>) -> CommandResult<Vec<HubBackup>> {
    state.backups()
}

#[tauri::command(async)]
pub fn hub_restore(state: State<'_, HubState>, name: String) -> CommandResult<HubStatus> {
    state.restore(&name)?;
    Ok(state.status())
}

/// The first port from `from` up that nothing listens on, for **Use another port** (feature
/// audit bug 7). It binds the way the hub does, on every address.
#[tauri::command]
pub fn hub_free_port(from: u16) -> CommandResult<u16> {
    free_port(from, |port| {
        std::net::TcpListener::bind(("0.0.0.0", port)).is_ok()
    })
    .ok_or_else(|| CommandError::new("hub_port_in_use", "No free port near this one"))
}

fn free_port(from: u16, is_free: impl Fn(u16) -> bool) -> Option<u16> {
    let start = from.max(1024);
    (start..=start.saturating_add(100)).find(|&port| is_free(port))
}

/// `data` or `backups`, in the system file manager.
#[tauri::command]
pub fn hub_folder_open(
    app: tauri::AppHandle,
    state: State<'_, HubState>,
    folder: String,
) -> CommandResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let path = match folder.as_str() {
        "data" => state.dir.clone(),
        "backups" => state.dir.join(BACKUP_FOLDER),
        _ => return Err(CommandError::new("open_failed", "Unknown folder")),
    };
    fs::create_dir_all(&path).map_err(io_failed("open_failed"))?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|error| CommandError::new("open_failed", error.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn finds_the_next_free_port() {
        assert_eq!(free_port(8787, |port| port > 8789), Some(8790));
        assert_eq!(free_port(80, |_| true), Some(1024));
        assert_eq!(free_port(8787, |_| false), None);
    }
}
