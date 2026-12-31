//! The data folders that restores moved aside: listed with their dates and sizes, and deleted only
//! when the user asks.

use std::fs;
use std::path::Path;

use serde::Serialize;

use super::encryption::{is_encrypted, remove_folder};
use super::{HubState, DATA_FOLDER};
use crate::error::{CommandError, CommandResult};

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OldHubData {
    name: String,
    /// When the restore moved it aside, in milliseconds since 1970.
    moved_at: u64,
    size_bytes: u64,
    encrypted: bool,
}

pub(super) fn aside_name(unix_seconds: u64) -> String {
    format!("{DATA_FOLDER}-before-restore-{unix_seconds}")
}

fn seconds_in(name: &str) -> Option<u64> {
    let digits = name
        .strip_prefix(DATA_FOLDER)?
        .strip_prefix("-before-restore-")?;
    digits
        .bytes()
        .all(|b| b.is_ascii_digit())
        .then(|| digits.parse().ok())?
}

fn folder_size(dir: &Path) -> std::io::Result<u64> {
    let mut size = 0;
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        // A link's own size, never what it points to.
        let meta = entry.metadata()?;
        size += if meta.is_dir() {
            folder_size(&entry.path())?
        } else {
            meta.len()
        };
    }
    Ok(size)
}

fn list(dir: &Path) -> CommandResult<Vec<OldHubData>> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(super::data::io_failed("hub_backup_failed")(error)),
    };
    let mut found: Vec<OldHubData> = entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let moved_at = seconds_in(&name)?.checked_mul(1000)?;
            let path = entry.path();
            Some(OldHubData {
                name,
                moved_at,
                size_bytes: folder_size(&path).unwrap_or(0),
                encrypted: is_encrypted(&path),
            })
        })
        .collect();
    found.sort_by_key(|each| std::cmp::Reverse(each.moved_at));
    Ok(found)
}

impl HubState {
    pub(super) fn old_data(&self) -> CommandResult<Vec<OldHubData>> {
        list(&self.dir)
    }

    pub(super) fn delete_old_data(&self, name: &str) -> CommandResult<()> {
        // Only a name this app gives, so nothing else can be deleted from the webview.
        if seconds_in(name).is_none() {
            return Err(CommandError::new("invalid_input", "Not an old hub folder"));
        }
        let _operation = self.one_operation();
        let path = self.dir.join(name);
        if path.is_dir() {
            remove_folder(&path)?;
            log::info!("old hub data deleted");
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_and_deletes_only_what_a_restore_moved_aside() {
        let dir = std::env::temp_dir().join(format!("avchetan-hub-old-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let old = aside_name(1_790_000_000);
        let newer = aside_name(1_795_000_000);
        for path in [
            old.as_str(),
            &format!("{newer}/encrypted"),
            "pglite-data/base",
            "backups",
        ] {
            fs::create_dir_all(dir.join(path)).unwrap();
        }
        fs::write(dir.join(&old).join("PG_VERSION"), "17").unwrap();

        let found = list(&dir).unwrap();
        assert_eq!(found.len(), 2);
        assert_eq!(
            (found[0].name.as_str(), found[0].encrypted),
            (&*newer, true)
        );
        assert_eq!(
            (found[1].moved_at, found[1].size_bytes, found[1].encrypted),
            (1_790_000_000_000, 2, false)
        );

        let state = HubState::load(dir.clone());
        for name in [
            "pglite-data",
            "backups",
            "../x",
            "pglite-data-before-restore-",
        ] {
            assert_eq!(
                state.delete_old_data(name).unwrap_err().code,
                "invalid_input"
            );
        }
        state.delete_old_data(&old).unwrap();
        assert!(!dir.join(&old).exists());
        assert!(dir.join("pglite-data").exists() && dir.join(&newer).exists());
        assert!(list(&dir.join("missing")).unwrap().is_empty());
    }
}
