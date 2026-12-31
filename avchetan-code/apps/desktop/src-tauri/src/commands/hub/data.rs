//! The hub's data folder: moving another hub's data in, and its daily backups.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;

use serde::Serialize;

use super::encryption::{is_encrypted, keep_imported_key, key_for_new_data, key_to_import};
use super::old_data::aside_name;
use super::process::push_log;
use super::program::{hub_command, program_path};
use super::{HubState, Phase, BACKUP_FOLDER, RESET_EPOCH_MARKER};
use crate::error::{CommandError, CommandResult};

impl HubState {
    /// `recovery_key`: typed in, for an encrypted folder that this PC's own keys don't open.
    pub(super) fn import(&self, source: &Path, recovery_key: Option<&str>) -> CommandResult<()> {
        // Held to the end, so the hub can't be turned on while the data is copied in.
        let _operation = self.one_operation();
        if self.lock().phase != Phase::Off {
            return Err(CommandError::new(
                "hub_running",
                "Turn the hub off before using other hub data",
            ));
        }
        let key = key_to_import(source, recovery_key)?;
        import_data(source, &self.data_dir(), key.as_deref())?;
        self.mark_reset_epoch()
    }

    fn mark_reset_epoch(&self) -> CommandResult<()> {
        // Moved-in data may be older than what devices sent: they must send everything again.
        fs::write(self.dir.join(RESET_EPOCH_MARKER), "").map_err(io_failed("hub_import_failed"))
    }

    pub(super) fn backups(&self) -> CommandResult<Vec<HubBackup>> {
        list_backups(&self.dir.join(BACKUP_FOLDER))
    }

    /// Puts a daily snapshot back. The current data is kept beside it, renamed, never deleted;
    /// if the restore fails, it goes back. The restored hub gets a new data epoch by itself.
    pub(super) fn restore(&self, name: &str) -> CommandResult<()> {
        if !is_snapshot_name(name) {
            return Err(CommandError::new("hub_backup_invalid", "Not a hub backup"));
        }
        let snapshot = self.dir.join(BACKUP_FOLDER).join(name);
        if !snapshot.is_file() {
            return Err(CommandError::new(
                "hub_backup_invalid",
                "That backup is gone",
            ));
        }
        // An encrypted snapshot needs this PC's recovery keys, its current one and any older.
        let keys = if name.ends_with(".age") {
            let keys = crate::backup_crypto::recovery_key_texts()?;
            if keys.is_empty() {
                return Err(CommandError::new(
                    "backup_needs_recovery_key",
                    "This backup is encrypted: enter your recovery key first",
                ));
            }
            keys
        } else {
            Vec::new()
        };
        let program = program_path()?;
        let _operation = self.one_operation();
        let was_on = self.lock().config.enabled;
        self.stop();
        // Without it the restored files are readable, and the next start encrypts them.
        let key = key_for_new_data()
            .inspect_err(|error| log::warn!("restoring without the data key: {}", error.code))
            .ok();
        let result = self.restore_stopped(&program, &snapshot, &keys, key.as_deref());
        // Whatever happened, a hub that was on runs again: on the restored data, or on its own.
        if was_on {
            self.start(false);
        }
        result
    }

    /// The restore itself, with the hub stopped. On failure the data folder is put back.
    fn restore_stopped(
        &self,
        program: &Path,
        snapshot: &Path,
        keys: &[String],
        data_key: Option<&str>,
    ) -> CommandResult<()> {
        let data = self.data_dir();
        let aside = self.dir.join(aside_name(unix_seconds()));
        if data.exists() {
            fs::rename(&data, &aside).map_err(io_failed("hub_restore_failed"))?;
        }
        let mut command = hub_command(program, &data);
        command.env("RESTORE_SNAPSHOT", snapshot);
        if let Some(key) = data_key {
            command.env("HUB_DATA_KEY", key);
        }
        if !keys.is_empty() {
            // Only to the restoring process, which exits when done: the hub never keeps them.
            command.env("RESTORE_RECOVERY_KEYS", keys.join("\n"));
        }
        let output = command.stdin(Stdio::null()).output();
        let restored = matches!(&output, Ok(output) if output.status.success());
        if !restored {
            if let Ok(output) = &output {
                let mut inner = self.lock();
                for line in String::from_utf8_lossy(&output.stdout).lines() {
                    push_log(&mut inner.logs, line.to_string());
                }
            }
            crate::error::warn_on_err("undo restore", remove_dir_if_present(&data));
            if aside.exists() {
                crate::error::warn_on_err("undo restore", fs::rename(&aside, &data));
            }
        }
        if restored {
            Ok(())
        } else {
            Err(CommandError::new(
                "hub_restore_failed",
                "The backup couldn't be restored; the hub kept its data",
            ))
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HubBackup {
    name: String,
    size_bytes: u64,
}

/// `hub-YYYY-MM-DD.tar.gz.age`, as the hub names its daily snapshots, encrypted to the recovery
/// key (security spec §10); `hub-YYYY-MM-DD.tar.gz` from before v0.6.0.
fn is_snapshot_name(name: &str) -> bool {
    let Some(date) = name.strip_prefix("hub-").and_then(|rest| {
        rest.strip_suffix(".tar.gz.age")
            .or_else(|| rest.strip_suffix(".tar.gz"))
    }) else {
        return false;
    };
    date.len() == 10
        && date.char_indices().all(|(index, c)| {
            if index == 4 || index == 7 {
                c == '-'
            } else {
                c.is_ascii_digit()
            }
        })
}

/// Newest first; a missing folder means no backups yet.
fn list_backups(dir: &Path) -> CommandResult<Vec<HubBackup>> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(io_failed("hub_backup_failed")(error)),
    };
    let mut backups: Vec<HubBackup> = entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let size_bytes = entry.metadata().ok()?.len();
            is_snapshot_name(&name).then_some(HubBackup { name, size_bytes })
        })
        .collect();
    backups.sort_by(|a, b| b.name.cmp(&a.name));
    Ok(backups)
}

fn unix_seconds() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_secs())
}

fn remove_dir_if_present(path: &Path) -> std::io::Result<()> {
    match fs::remove_dir_all(path) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

pub(super) fn remove_if_present(path: &Path) -> std::io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

pub(super) fn io_failed(code: &'static str) -> impl Fn(std::io::Error) -> CommandError {
    move |error| CommandError::new(code, error.to_string())
}

/// A PGlite data folder always holds `PG_VERSION`; an encrypted hub's has a note by that name.
pub(super) fn has_entries(dir: &Path) -> bool {
    dir.join("PG_VERSION").is_file() || is_encrypted(dir)
}

/// Copies a hub's PGlite folder (from `start:hub` or a backup) into an empty data folder.
/// `key` is that of an encrypted one.
fn import_data(source: &Path, target: &Path, key: Option<&str>) -> CommandResult<()> {
    if !has_entries(source) {
        return Err(CommandError::new(
            "hub_import_not_hub_data",
            "That folder doesn't hold hub data. Choose the pglite-data folder",
        ));
    }
    if has_entries(target) {
        return Err(CommandError::new(
            "hub_import_target_not_empty",
            "The built-in hub already has data",
        ));
    }
    let partial = partial_import(target);
    remove_dir_if_present(&partial).map_err(io_failed("hub_import_failed"))?;
    let imported = copy_into_place(source, &partial, target, key);
    if imported.is_err() {
        // It may hold readable entries, and nothing else would ever delete it.
        crate::error::warn_on_err("undo import", remove_dir_if_present(&partial));
    }
    imported
}

/// Where an import copies to first.
fn partial_import(data: &Path) -> PathBuf {
    data.with_extension("importing")
}

/// Deletes what an import left when the app was closed half-way through it.
pub(super) fn remove_partial_import(data: &Path) {
    crate::error::warn_on_err(
        "remove a partial import",
        remove_dir_if_present(&partial_import(data)),
    );
}

fn copy_into_place(
    source: &Path,
    partial: &Path,
    target: &Path,
    key: Option<&str>,
) -> CommandResult<()> {
    copy_dir(source, partial).map_err(io_failed("hub_import_failed"))?;
    // A half-copied folder never looks like hub data: it's renamed into place at the end.
    if target.exists() {
        fs::remove_dir(target).map_err(io_failed("hub_import_target_not_empty"))?;
    }
    keep_imported_key(key)?;
    fs::rename(partial, target).map_err(io_failed("hub_import_failed"))
}

/// Copies a folder of plain files and folders. A symbolic link (or a Windows junction) is
/// refused rather than followed: a link in a chosen folder could otherwise pull any file the
/// user can read, such as a key, into the hub's data.
fn copy_dir(source: &Path, target: &Path) -> std::io::Result<()> {
    if fs::symlink_metadata(source)?.file_type().is_symlink() {
        return Err(not_plain(source));
    }
    fs::create_dir_all(target)?;
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        let to = target.join(entry.file_name());
        let kind = entry.file_type()?;
        if kind.is_dir() {
            copy_dir(&entry.path(), &to)?;
        } else if kind.is_file() {
            fs::copy(entry.path(), to)?;
        } else {
            return Err(not_plain(&entry.path()));
        }
    }
    Ok(())
}

fn not_plain(path: &Path) -> std::io::Error {
    std::io::Error::new(
        std::io::ErrorKind::InvalidInput,
        format!("{} is a link, not a file or folder", path.display()),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("avchetan-hub-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn fake_hub_data(dir: &Path) {
        fs::create_dir_all(dir.join("base/1")).unwrap();
        fs::write(dir.join("PG_VERSION"), "17").unwrap();
        fs::write(dir.join("base/1/table"), "rows").unwrap();
    }

    #[test]
    fn refuses_a_link_in_the_folder_it_imports() {
        let dir = temp_dir("import-link");
        fake_hub_data(&dir.join("old"));
        fs::write(dir.join("secret.txt"), "private").unwrap();
        #[cfg(unix)]
        let made = std::os::unix::fs::symlink(dir.join("secret.txt"), dir.join("old/base/link"));
        #[cfg(windows)]
        let made =
            std::os::windows::fs::symlink_file(dir.join("secret.txt"), dir.join("old/base/link"));
        if made.is_err() {
            // Windows makes links only with Developer Mode or as administrator.
            eprintln!("skipped: this account can't make symbolic links");
            return;
        }
        let target = dir.join("hub/pglite-data");
        fs::create_dir_all(&target).unwrap();

        assert!(import_data(&dir.join("old"), &target, None).is_err());
        assert!(!target.join("base/link").exists());
    }

    #[test]
    fn imports_hub_data_into_an_empty_folder() {
        let dir = temp_dir("import");
        fake_hub_data(&dir.join("old"));
        let target = dir.join("hub/pglite-data");
        fs::create_dir_all(&target).unwrap();
        import_data(&dir.join("old"), &target, None).unwrap();
        assert_eq!(
            fs::read_to_string(target.join("base/1/table")).unwrap(),
            "rows"
        );
        assert!(!dir.join("hub/pglite-data.importing").exists());
    }

    #[test]
    fn refuses_a_folder_without_hub_data_or_a_target_with_data() {
        let dir = temp_dir("refuse");
        fs::create_dir_all(dir.join("documents")).unwrap();
        let error = import_data(&dir.join("documents"), &dir.join("target"), None).unwrap_err();
        assert_eq!(error.code, "hub_import_not_hub_data");

        fake_hub_data(&dir.join("old"));
        fake_hub_data(&dir.join("target"));
        let error = import_data(&dir.join("old"), &dir.join("target"), None).unwrap_err();
        assert_eq!(error.code, "hub_import_target_not_empty");
    }

    #[test]
    fn leaves_no_partial_copy_after_a_failed_import() {
        let dir = temp_dir("import-fails");
        fake_hub_data(&dir.join("old"));
        let target = dir.join("hub/pglite-data");
        // Not hub data, so it isn't refused at first, but not empty either.
        fs::create_dir_all(target.join("something")).unwrap();

        let error = import_data(&dir.join("old"), &target, None).unwrap_err();

        assert_eq!(error.code, "hub_import_target_not_empty");
        assert!(!partial_import(&target).exists());
        assert!(target.join("something").exists());
    }

    #[test]
    fn a_partial_import_is_gone_at_the_next_start() {
        let dir = temp_dir("import-stopped");
        fake_hub_data(&dir.join("pglite-data"));
        fake_hub_data(&dir.join("pglite-data.importing"));

        let state = HubState::load(dir.clone());

        assert!(!dir.join("pglite-data.importing").exists());
        assert!(has_entries(&state.data_dir()));
    }

    #[test]
    fn asks_for_a_new_data_epoch_after_moving_data_in() {
        let dir = temp_dir("epoch");
        fake_hub_data(&dir.join("old"));
        let state = HubState::load(dir.join("hub"));
        state.import(&dir.join("old"), None).unwrap();
        assert!(dir.join("hub").join(RESET_EPOCH_MARKER).is_file());
        remove_if_present(&dir.join("hub").join(RESET_EPOCH_MARKER)).unwrap();
        remove_if_present(&dir.join("hub").join(RESET_EPOCH_MARKER)).unwrap();
    }

    #[test]
    fn a_failed_restore_puts_the_data_back() {
        let dir = temp_dir("restore-fails");
        let state = HubState::load(dir.join("hub"));
        fake_hub_data(&state.data_dir());
        // No program there: the restore can't run.
        let missing = dir.join("no-such-hub-program");

        let result = state.restore_stopped(&missing, &dir.join("hub-2026-11-01.tar.gz"), &[], None);

        assert_eq!(result.unwrap_err().code, "hub_restore_failed");
        assert!(has_entries(&state.data_dir()));
    }

    #[test]
    fn lists_only_dated_hub_backups_newest_first() {
        let dir = temp_dir("backups");
        for name in [
            "hub-2026-11-02.tar.gz",
            "hub-2026-11-04.tar.gz.age",
            "hub-2026-11-03.tar.gz.age.failed",
            "notes.txt",
            "hub-x.tar.gz",
        ] {
            fs::write(dir.join(name), "x").unwrap();
        }
        let names: Vec<String> = list_backups(&dir)
            .unwrap()
            .into_iter()
            .map(|b| b.name)
            .collect();
        assert_eq!(
            names,
            ["hub-2026-11-04.tar.gz.age", "hub-2026-11-02.tar.gz"]
        );
        assert!(list_backups(&dir.join("missing")).unwrap().is_empty());
        assert!(!is_snapshot_name("../hub-2026-11-04.tar.gz"));
    }
}
