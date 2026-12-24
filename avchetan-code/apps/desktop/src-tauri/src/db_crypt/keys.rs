//! The database key, and where it and the recovery keys are kept.

use age::pq::Identity;
use rusqlite::Connection;

use std::io;
use std::str::FromStr;

use super::{KEY_BYTES, KEY_SECRET};
use crate::backup_crypto;
use crate::error::CommandResult;

/// A database key: 64 hex digits, used as SQLCipher's raw key (`x'…'`), so opening skips the
/// passphrase derivation. Never logged or shown.
#[derive(Clone, PartialEq, Eq)]
pub struct DbKey(pub(super) String);

impl std::fmt::Debug for DbKey {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("DbKey(…)")
    }
}

impl DbKey {
    pub(crate) fn generate() -> io::Result<Self> {
        let mut bytes = [0u8; KEY_BYTES];
        getrandom::fill(&mut bytes).map_err(|error| io::Error::other(error.to_string()))?;
        Ok(Self(
            bytes.iter().map(|byte| format!("{byte:02x}")).collect(),
        ))
    }

    pub(super) fn parse(text: &str) -> Option<Self> {
        let text = text.trim();
        (text.len() == KEY_BYTES * 2 && text.bytes().all(|byte| byte.is_ascii_hexdigit()))
            .then(|| Self(text.to_ascii_lowercase()))
    }

    /// The SQL literal SQLCipher reads as a raw key. Only hex digits, so safe to format in.
    pub(super) fn literal(&self) -> String {
        format!("\"x'{}'\"", self.0)
    }

    /// Must be the first statement on a new connection.
    pub fn apply(&self, connection: &Connection) -> rusqlite::Result<()> {
        connection.execute_batch(&format!("PRAGMA key = {};", self.literal()))
    }
}

/// Where the secrets live: Credential Manager in the app, memory in tests.
pub trait KeyStore {
    fn db_key(&self) -> CommandResult<Option<String>>;
    fn set_db_key(&self, key: &str) -> CommandResult<()>;
    /// Every recovery key this PC holds, its current one first.
    fn recovery_keys(&self) -> CommandResult<Vec<Identity>>;
    /// A recovery key typed in to unlock the database becomes the current one; a different
    /// current one moves to the older keys (as packages/sync recovery-store.ts keepRecoveryKey).
    fn adopt_recovery_key(&self, text: &str) -> CommandResult<()>;
}

/// The keys in Credential Manager.
pub struct SystemKeys;

impl KeyStore for SystemKeys {
    fn db_key(&self) -> CommandResult<Option<String>> {
        crate::commands::secrets::read(KEY_SECRET)
    }

    fn set_db_key(&self, key: &str) -> CommandResult<()> {
        crate::commands::secrets::write(KEY_SECRET, key)
    }

    fn recovery_keys(&self) -> CommandResult<Vec<Identity>> {
        Ok(backup_crypto::recovery_key_texts()?
            .iter()
            .filter_map(|text| Identity::from_str(text).ok())
            .collect())
    }

    fn adopt_recovery_key(&self, text: &str) -> CommandResult<()> {
        backup_crypto::adopt_recovery_key(text)
    }
}
