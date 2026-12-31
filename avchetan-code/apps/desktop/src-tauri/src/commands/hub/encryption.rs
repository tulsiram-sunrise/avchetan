//! The key of the hub's encrypted files (ADR-0045), and what the hub says about them.
//!
//! The key is 64 random bytes in Credential Manager, given to the hub program like its other
//! secrets. The hub keeps a copy in its data folder, encrypted to the recovery key: whatever is in
//! Credential Manager, that copy is the key of the files beside it.

use std::fs;
use std::path::Path;
use std::str::FromStr;

use age::pq::Identity;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::Engine;
use serde::{Deserialize, Serialize};

use super::data::io_failed;
use super::{HubState, Phase};
use crate::backup_crypto;
use crate::commands::secrets;
use crate::error::{CommandError, CommandResult};

/// Credential Manager name of the hub's data key; Rust-only (commands/secrets.rs RUST_ONLY).
pub const DATA_KEY_SECRET: &str = "hub:server:data-key";
const KEY_BYTES: usize = 64;
/// Both in the data folder (apps/server/src/hub-data/folder.ts).
const ENCRYPTED_FOLDER: &str = "encrypted";
const SEALED_KEY_FILE: &str = "data-key.json";

/// How the hub says its data is kept (`hubDataLine` in apps/server/src/hub-data/data-state.ts).
#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "snake_case", tag = "kind")]
pub enum DataState {
    Encrypting,
    Encrypted,
    /// Readable until there is a recovery key.
    NeedsRecoveryKey,
    /// Readable, and a recovery key was made since: the next start encrypts it.
    Ready,
    /// Still readable: encrypting it failed.
    #[serde(rename_all = "camelCase")]
    Failed {
        code: &'static str,
        needed_mb: Option<u32>,
    },
}

/// The state in a line of the hub's output, if it is one of those lines.
pub(super) fn data_line(line: &str) -> Option<DataState> {
    let mut words = line
        .trim()
        .strip_prefix("avchetan-hub data ")?
        .split_whitespace();
    Some(match words.next()? {
        "encrypting" => DataState::Encrypting,
        "encrypted" => DataState::Encrypted,
        "needs_recovery_key" => DataState::NeedsRecoveryKey,
        "ready" => DataState::Ready,
        "failed" => DataState::Failed {
            code: match words.next() {
                Some("hub_encrypt_no_space") => "hub_encrypt_no_space",
                _ => "hub_encrypt_failed",
            },
            needed_mb: words.next().and_then(|mb| mb.parse().ok()),
        },
        _ => return None,
    })
}

pub(super) fn is_encrypted(data: &Path) -> bool {
    data.join(ENCRYPTED_FOLDER).is_dir()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SealedKey {
    sealed_key: String,
}

/// The key in the data folder's own copy, if any of `identities` opens it.
fn sealed_key(data: &Path, identities: &[Identity]) -> Option<String> {
    let text = fs::read_to_string(data.join(SEALED_KEY_FILE)).ok()?;
    let sealed: SealedKey = serde_json::from_str(&text).ok()?;
    let file = STANDARD.decode(sealed.sealed_key).ok()?;
    let key = backup_crypto::decrypt_bytes(&file, identities).ok()?;
    (key.len() == KEY_BYTES).then(|| URL_SAFE_NO_PAD.encode(key))
}

fn new_data_key() -> CommandResult<String> {
    let mut bytes = [0u8; KEY_BYTES];
    getrandom::fill(&mut bytes)
        .map_err(|error| CommandError::new("hub_start_failed", error.to_string()))?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

pub(super) fn locked() -> CommandError {
    CommandError::new(
        "hub_data_needs_recovery_key",
        "The hub's data is locked: enter your recovery key",
    )
}

/// The key for the files in `data`, given the one in Credential Manager.
fn key_for(data: &Path, stored: Option<String>, identities: &[Identity]) -> CommandResult<String> {
    if is_encrypted(data) {
        return sealed_key(data, identities).or(stored).ok_or_else(locked);
    }
    stored.map_or_else(new_data_key, Ok)
}

fn held_identities() -> CommandResult<Vec<Identity>> {
    Ok(backup_crypto::recovery_key_texts()?
        .iter()
        .filter_map(|text| Identity::from_str(text).ok())
        .collect())
}

/// The key to give the hub for `data`, kept in Credential Manager before anything uses it.
pub(super) fn data_key(data: &Path) -> CommandResult<String> {
    kept(|stored| key_for(data, stored, &held_identities()?))
}

/// The key for a folder the hub is about to fill: the one Credential Manager has, or a new one.
pub(super) fn key_for_new_data() -> CommandResult<String> {
    kept(|stored| stored.map_or_else(new_data_key, Ok))
}

fn kept(choose: impl Fn(Option<String>) -> CommandResult<String>) -> CommandResult<String> {
    let stored = secrets::read(DATA_KEY_SECRET)?;
    let key = choose(stored.clone())?;
    if stored.as_deref() != Some(key.as_str()) {
        secrets::write(DATA_KEY_SECRET, &key)?;
        log::info!("hub data key stored");
    }
    Ok(key)
}

fn typed_identity(typed: &str) -> CommandResult<Identity> {
    Identity::from_str(&crate::db_crypt::normalize_recovery_key(typed)).map_err(|_| {
        CommandError::new(
            "recovery_key_invalid",
            "That isn't a recovery key. It starts with AGE-SECRET-KEY-PQ-1",
        )
    })
}

/// The key of an encrypted folder opened with a recovery key typed in.
fn key_with(data: &Path, typed: &str) -> CommandResult<String> {
    sealed_key(data, &[typed_identity(typed)?]).ok_or_else(|| {
        CommandError::new(
            "recovery_key_wrong",
            "That recovery key doesn't open the hub's data. Try the one you had before it",
        )
    })
}

/// The key of a folder about to be moved in, or None when it is readable. Asked before anything is
/// copied, so a folder nobody can open is never moved in.
pub(super) fn key_to_import(source: &Path, typed: Option<&str>) -> CommandResult<Option<String>> {
    if !is_encrypted(source) {
        return Ok(None);
    }
    let key = match typed.filter(|text| !text.trim().is_empty()) {
        Some(typed) => key_with(source, typed)?,
        None => sealed_key(source, &held_identities()?).ok_or_else(locked)?,
    };
    Ok(Some(key))
}

impl HubState {
    /// The hub's data opened with a recovery key typed in; then the hub starts, if it is on.
    pub(super) fn unlock(&self, typed: &str) -> CommandResult<()> {
        let _operation = self.one_operation();
        let key = key_with(&self.data_dir(), typed)?;
        secrets::write(DATA_KEY_SECRET, &key)?;
        log::info!("hub data opened with the recovery key");
        self.stop();
        self.start_if_enabled();
        Ok(())
    }

    /// This PC has a recovery key again: a hub that waited for one tries once more.
    pub(super) fn retry_if_locked(&self) {
        let _operation = self.one_operation();
        let waits = {
            let inner = self.lock();
            inner.phase == Phase::Failed && inner.error == Some("hub_data_needs_recovery_key")
        };
        if waits {
            self.start(false);
        }
    }
}

/// Written before the moved-in files get their name, so they are never without their key.
pub(super) fn keep_imported_key(key: Option<&str>) -> CommandResult<()> {
    key.map_or(Ok(()), |key| secrets::write(DATA_KEY_SECRET, key))
}

/// Removes a readable or encrypted data folder left aside, whole.
pub(super) fn remove_folder(path: &Path) -> CommandResult<()> {
    fs::remove_dir_all(path).map_err(io_failed("hub_old_data_delete_failed"))
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::slice::from_ref;

    use super::*;

    fn encrypted_folder(name: &str, key: &[u8], recovery: &Identity) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("avchetan-hub-key-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join(ENCRYPTED_FOLDER)).unwrap();
        let sealed = backup_crypto::encrypt_bytes(key, &recovery.to_public()).unwrap();
        let text = serde_json::json!({
            "version": 1, "recipient": "age1pq1…", "sealedKey": STANDARD.encode(sealed)
        });
        fs::write(dir.join(SEALED_KEY_FILE), text.to_string()).unwrap();
        dir
    }

    #[test]
    fn reads_the_state_lines_the_hub_writes() {
        // The same lines are written in apps/server/src/hub-data/data-state.test.ts.
        assert_eq!(
            data_line("avchetan-hub data encrypting\n"),
            Some(DataState::Encrypting)
        );
        assert_eq!(
            data_line("avchetan-hub data failed hub_encrypt_no_space 512"),
            Some(DataState::Failed {
                code: "hub_encrypt_no_space",
                needed_mb: Some(512)
            })
        );
        assert_eq!(
            data_line("avchetan-hub data failed hub_encrypt_failed"),
            Some(DataState::Failed {
                code: "hub_encrypt_failed",
                needed_mb: None
            })
        );
        assert_eq!(data_line("INFO [hub-data] hub data encrypted {}"), None);
        assert_eq!(data_line("avchetan-hub data something-newer"), None);
    }

    #[test]
    fn the_folders_own_copy_of_the_key_wins() {
        let recovery = Identity::generate();
        let dir = encrypted_folder("wins", &[7; KEY_BYTES], &recovery);
        let key = URL_SAFE_NO_PAD.encode([7; KEY_BYTES]);
        let other = || Some("another hub's key".to_string());

        assert_eq!(key_for(&dir, None, from_ref(&recovery)).unwrap(), key);
        assert_eq!(key_for(&dir, other(), from_ref(&recovery)).unwrap(), key);
        // No recovery key here opens the copy: the stored one is all there is.
        let stranger = [Identity::generate()];
        assert_eq!(
            key_for(&dir, other(), &stranger).unwrap(),
            "another hub's key"
        );
        let error = key_for(&dir, None, &stranger).unwrap_err();
        assert_eq!(error.code, "hub_data_needs_recovery_key");
    }

    #[test]
    fn makes_a_key_only_for_data_that_has_none() {
        let dir = std::env::temp_dir().join("avchetan-hub-key-no-such-folder");
        let made = key_for(&dir, None, &[]).unwrap();
        assert_eq!(URL_SAFE_NO_PAD.decode(&made).unwrap().len(), KEY_BYTES);
        assert_ne!(made, key_for(&dir, None, &[]).unwrap());
        assert_eq!(
            key_for(&dir, Some(made.clone()), &[]).unwrap(),
            made.clone()
        );
    }

    #[test]
    fn a_typed_recovery_key_opens_the_folder_or_says_why_not() {
        use age::secrecy::ExposeSecret;
        let recovery = Identity::generate();
        let dir = encrypted_folder("typed", &[9; KEY_BYTES], &recovery);
        let typed = recovery.to_string().expose_secret().to_lowercase();
        assert_eq!(
            key_with(&dir, &format!(" {typed}\n")).unwrap(),
            URL_SAFE_NO_PAD.encode([9; KEY_BYTES])
        );
        let wrong = Identity::generate().to_string();
        assert_eq!(
            key_with(&dir, wrong.expose_secret()).unwrap_err().code,
            "recovery_key_wrong"
        );
        assert_eq!(
            key_with(&dir, "hello").unwrap_err().code,
            "recovery_key_invalid"
        );
    }
}
