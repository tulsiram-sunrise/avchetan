//! The hub program and what it is started with: only the env vars it needs, its keys and models.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};

use super::data::io_failed;
use super::encryption::data_key;
use super::{
    HubConfig, BACKUP_FOLDER, DATA_FOLDER, KEY_SECRET, RESET_EPOCH_MARKER, SERVER_DEVICE_FILE,
    TOKEN_SECRET,
};
use crate::commands::secrets;
use crate::error::{CommandError, CommandResult};

/// Passed through to the hub so Node runs normally; nothing else from the app's environment is.
const PASSED_ENV: [&str; 12] = [
    "SystemRoot",
    "WINDIR",
    "PATH",
    "TEMP",
    "TMP",
    "USERPROFILE",
    "LOCALAPPDATA",
    "APPDATA",
    "PROGRAMDATA",
    "COMPUTERNAME",
    "HOME",
    "LANG",
];

/// The hub program: beside the app once installed, or where `build:sidecar` puts it in a
/// development build.
pub(super) fn program_path() -> CommandResult<PathBuf> {
    let name = if cfg!(windows) {
        "avchetan-hub.exe"
    } else {
        "avchetan-hub"
    };
    let mut candidates = Vec::new();
    if let Some(dir) = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_path_buf))
    {
        candidates.push(dir.join(name));
    }
    if cfg!(debug_assertions) {
        let built = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../server/dist/sidecar");
        if let Ok(entries) = fs::read_dir(&built) {
            candidates.extend(entries.flatten().map(|entry| entry.path()).filter(|path| {
                path.file_name()
                    .and_then(|name| name.to_str())
                    .is_some_and(|name| name.starts_with("avchetan-hub-"))
            }));
        }
    }
    candidates
        .into_iter()
        .find(|path| path.is_file())
        .ok_or_else(|| {
            CommandError::new(
                "hub_program_missing",
                "The hub program isn't installed with this copy of Avchetan",
            )
        })
}

/// The hub program on a PGlite folder, with only the env vars Node needs from this app, and no
/// console window.
pub(super) fn hub_command(program: &Path, data: &Path) -> Command {
    let mut command = Command::new(program);
    command.env_clear();
    for name in PASSED_ENV {
        if let Some(value) = std::env::var_os(name) {
            command.env(name, value);
        }
    }
    command
        .env("DB_DRIVER", "pglite")
        .env("PGLITE_DATA_DIR", data);
    if let Some(dir) = program.parent() {
        command.current_dir(dir);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

/// The hub's secret key from the keychain, made the first time. It never changes after that:
/// every paired device knows the hub by its public half.
fn hub_key() -> CommandResult<String> {
    if let Some(key) = secrets::read(KEY_SECRET)? {
        return Ok(key);
    }
    let key = new_key()?;
    secrets::write(KEY_SECRET, &key)?;
    Ok(key)
}

/// 32 random bytes as unpadded base64url, the form `HUB_SECRET_KEY` takes.
fn new_key() -> CommandResult<String> {
    use base64::Engine;
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes)
        .map_err(|error| CommandError::new("hub_start_failed", error.to_string()))?;
    Ok(base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes))
}

pub(super) fn spawn(dir: &Path, config: &HubConfig) -> CommandResult<Child> {
    let program = program_path()?;
    let token = secrets::read(TOKEN_SECRET)?
        .ok_or_else(|| CommandError::new("hub_token_missing", "The hub has no setup secret yet"))?;
    let key = hub_key()?;
    let data = dir.join(DATA_FOLDER);
    let data_key = data_key(&data)?;
    let backups = dir.join(BACKUP_FOLDER);
    fs::create_dir_all(&backups).map_err(io_failed("hub_start_failed"))?;

    let mut command = hub_command(&program, &data);
    command
        .envs([
            ("SERVER_PROFILE", "hub"),
            ("BIND_HOST", "0.0.0.0"),
            ("SHUTDOWN_ON_STDIN_CLOSE", "true"),
            ("NODE_ENV", "production"),
        ])
        .env("PORT", config.port.to_string())
        .env("BACKUP_DIR", &backups)
        .env("SERVER_DEVICE_FILE", dir.join(SERVER_DEVICE_FILE))
        .env("SYNC_TOKEN", token)
        .env("HUB_SECRET_KEY", key)
        .env("HUB_DATA_KEY", data_key);
    if dir.join(RESET_EPOCH_MARKER).is_file() {
        command.env("RESET_DATA_EPOCH", "true");
    }
    let slots = [
        ("EXTRACTION", &config.extraction),
        ("ANALYSIS", &config.analysis),
        ("EMBEDDING", &config.embedding),
    ];
    for (prefix, slot) in slots {
        let Some(slot) = slot else { continue };
        command
            .env(format!("{prefix}_PROVIDER"), &slot.provider)
            .env(format!("{prefix}_MODEL"), &slot.model);
        if slot.provider != "ollama" {
            if let Some(key) = secrets::read(&format!("provider:{}:apiKey", slot.provider))? {
                command.env(format!("{}_API_KEY", slot.provider.to_uppercase()), key);
            }
        }
    }
    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(io_failed("hub_start_failed"))
}

#[cfg(test)]
mod tests {
    #[test]
    fn new_keys_are_32_random_bytes_in_base64url() {
        let first = super::new_key().unwrap();
        let second = super::new_key().unwrap();
        assert_eq!(first.len(), 43);
        assert!(first
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));
        assert_ne!(first, second);
    }
}
