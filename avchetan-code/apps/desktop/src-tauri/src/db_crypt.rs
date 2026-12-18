//! The PC's database encrypted with SQLCipher (security spec §13, ADR-0036 "The PC's database").
//!
//! The database key is 32 random bytes, kept in Credential Manager (only Rust reads it) and also
//! next to the database in `avchetan.db.key.age`, encrypted to the recovery key, so a Windows
//! reinstall doesn't strand the data. A database is encrypted from the first start at which the
//! PC holds a recovery key (decided 2026-12-06): before that there would be no backup to make
//! first and no way back after a reinstall. An existing plain database is converted once:
//! an encrypted backup first, `sqlcipher_export` into a new file, the new file checked
//! (integrity and every table's row count), and only then the files swapped. Any failure keeps
//! the plain file in use.

use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::str::FromStr;

use age::pq::Identity;
use rusqlite::Connection;

use crate::backup_crypto;
use crate::error::{CommandError, CommandResult};

/// Credential Manager name of the database key; Rust-only (commands/secrets.rs RUST_ONLY).
pub const KEY_SECRET: &str = "db:key";
const WRAPPED_SUFFIX: &str = ".key.age";
const ENCRYPTING_SUFFIX: &str = ".encrypting";
const OLD_PLAIN_SUFFIX: &str = ".plain";
const LOCKED_SUFFIX: &str = ".locked";
/// The first 16 bytes of every plain SQLite file; an encrypted one starts with random bytes.
const SQLITE_HEADER: &[u8; 16] = b"SQLite format 3\0";
const KEY_BYTES: usize = 32;

/// A database key: 64 hex digits, used as SQLCipher's raw key (`x'…'`), so opening skips the
/// passphrase derivation. Never logged or shown.
#[derive(Clone, PartialEq, Eq)]
pub struct DbKey(String);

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

    fn parse(text: &str) -> Option<Self> {
        let text = text.trim();
        (text.len() == KEY_BYTES * 2 && text.bytes().all(|byte| byte.is_ascii_hexdigit()))
            .then(|| Self(text.to_ascii_lowercase()))
    }

    /// The SQL literal SQLCipher reads as a raw key. Only hex digits, so safe to format in.
    fn literal(&self) -> String {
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

/// How the database opens after [`prepare`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Prepared {
    Encrypted(DbKey),
    /// Still plain: `failed` names why encrypting it failed, `None` while it waits for a key.
    Plain {
        failed: Option<&'static str>,
    },
}

/// Why the database can't open.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Locked {
    /// Its key is gone from Credential Manager; the recovery key opens the copy next to it.
    NeedsRecoveryKey,
    /// Its key is gone and there is no copy to open: only starting fresh is left.
    KeyLost,
}

impl Locked {
    pub fn error(self) -> CommandError {
        match self {
            Self::NeedsRecoveryKey => CommandError::new(
                "database_needs_recovery_key",
                "This PC's data is locked: enter your recovery key",
            ),
            Self::KeyLost => {
                CommandError::new("database_key_lost", "The key to this PC's data is gone")
            }
        }
    }
}

fn sibling(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(suffix);
    PathBuf::from(name)
}

pub fn wrapped_path(database: &Path) -> PathBuf {
    sibling(database, WRAPPED_SUFFIX)
}

/// A database file that exists, isn't empty and isn't plain SQLite.
pub fn is_encrypted_file(path: &Path) -> io::Result<bool> {
    let mut file = match fs::File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(error),
    };
    let mut header = [0u8; 16];
    let mut read = 0;
    while read < header.len() {
        match file.read(&mut header[read..])? {
            0 => break,
            count => read += count,
        }
    }
    Ok(read > 0 && (read < header.len() || &header != SQLITE_HEADER))
}

/// Opens `path` with `key` (or plain), without the webview's settings.
pub fn open_with(path: &Path, key: Option<&DbKey>) -> rusqlite::Result<Connection> {
    let connection = Connection::open(path)?;
    if let Some(key) = key {
        key.apply(&connection)?;
    }
    Ok(connection)
}

/// Whether `key` opens the database at `path` (a wrong key fails at the first read).
fn opens(path: &Path, key: &DbKey) -> bool {
    open_with(path, Some(key))
        .and_then(|connection| {
            connection.query_row("SELECT count(*) FROM sqlite_master", [], |row| {
                row.get::<_, i64>(0)
            })
        })
        .is_ok()
}

/// Copies everything in `source` into a new database at `target`, plain (`key` `None`) or
/// encrypted, in one read transaction, so the copy is consistent while others write.
pub fn export(source: &Connection, target: &Path, key: Option<&DbKey>) -> rusqlite::Result<()> {
    let key = key.map_or_else(|| "''".to_string(), DbKey::literal);
    source.execute(
        &format!("ATTACH DATABASE ?1 AS export KEY {key}"),
        [target.display().to_string()],
    )?;
    let copied = (|| {
        source.execute_batch("BEGIN")?;
        source.query_row("SELECT sqlcipher_export('export')", [], |_| Ok(()))?;
        let version: i64 = source.pragma_query_value(None, "user_version", |row| row.get(0))?;
        source.pragma_update(Some("export"), "user_version", version)?;
        source.execute_batch("COMMIT")
    })();
    if copied.is_err() && !source.is_autocommit() {
        crate::error::warn_on_err("roll back an export", source.execute_batch("ROLLBACK"));
    }
    let detached = source.execute_batch("DETACH DATABASE export");
    copied.and(detached)
}

/// Each table's row count, by name.
fn table_counts(connection: &Connection) -> rusqlite::Result<Vec<(String, i64)>> {
    let mut statement = connection.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )?;
    let names: Vec<String> = statement
        .query_map([], |row| row.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    names
        .into_iter()
        .map(|name| {
            let quoted = name.replace('"', "\"\"");
            let count =
                connection.query_row(&format!("SELECT count(*) FROM \"{quoted}\""), [], |row| {
                    row.get(0)
                })?;
            Ok((name, count))
        })
        .collect()
}

/// The database key, encrypted to `recovery`, next to the database (written whole or not at all).
/// The new file must open with `recovery` and give back `key` before it replaces the old one
/// (answers spec §1, step 5): a copy that doesn't open would leave a lost key unrecoverable.
fn write_wrapped(database: &Path, key: &DbKey, recovery: &Identity) -> io::Result<()> {
    let bytes = backup_crypto::encrypt_bytes(key.0.as_bytes(), &recovery.to_public())?;
    let target = wrapped_path(database);
    let partial = sibling(&target, ".partial");
    let mut file = fs::File::create(&partial)?;
    io::Write::write_all(&mut file, &bytes)?;
    file.sync_all()?;
    drop(file);
    if read_key_file(&partial, std::slice::from_ref(recovery)).as_ref() != Some(key) {
        crate::error::warn_on_err("remove a bad key copy", fs::remove_file(&partial));
        return Err(io::Error::other("the new database key copy didn't open"));
    }
    fs::rename(&partial, target)
}

/// The database key in a key copy file, if any of `identities` opens it.
fn read_key_file(path: &Path, identities: &[Identity]) -> Option<DbKey> {
    let bytes = fs::read(path).ok()?;
    let plain = backup_crypto::decrypt_bytes(&bytes, identities).ok()?;
    DbKey::parse(std::str::from_utf8(&plain).ok()?)
}

/// The database key in the copy next to the database, if any of `identities` opens it.
fn read_wrapped(database: &Path, identities: &[Identity]) -> Option<DbKey> {
    read_key_file(&wrapped_path(database), identities)
}

/// Keeps the copy next to the database encrypted to the current recovery key (it changes when
/// this PC takes its hub's key). Returns whether it wrote one.
pub fn ensure_wrapped(database: &Path, key: &DbKey, current: &Identity) -> io::Result<bool> {
    if read_wrapped(database, std::slice::from_ref(current)).as_ref() == Some(key) {
        return Ok(false);
    }
    write_wrapped(database, key, current)?;
    Ok(true)
}

/// Finishes or undoes a swap a crash interrupted, and removes a half-made encrypted copy.
fn recover_interrupted(database: &Path) -> io::Result<()> {
    let old = sibling(database, OLD_PLAIN_SUFFIX);
    if old.exists() {
        if database.exists() {
            // The checked encrypted file was already in place.
            fs::remove_file(&old)?;
        } else {
            fs::rename(&old, database)?;
        }
    }
    backup_crypto::remove_if_present(&sibling(database, ENCRYPTING_SUFFIX))
}

/// Gets the database ready to open: finds its key, makes one for a new database, or converts a
/// plain one, as described at the top of this file. `backup` makes the encrypted backup that
/// comes before a conversion.
pub fn prepare(
    database: &Path,
    keys: &dyn KeyStore,
    backup: &dyn Fn(&Identity) -> CommandResult<()>,
) -> Result<Prepared, Locked> {
    crate::error::warn_on_err(
        "recover an interrupted encryption",
        recover_interrupted(database),
    );
    let identities = keys.recovery_keys().unwrap_or_else(|error| {
        log::warn!("could not read the recovery keys: {}", error.code);
        Vec::new()
    });
    if is_encrypted_file(database).unwrap_or(false) {
        let key = unlock_existing(database, keys, &identities)?;
        if let Some(current) = identities.first() {
            crate::error::warn_on_err(
                "keep the database key with the recovery key",
                ensure_wrapped(database, &key, current),
            );
        }
        return Ok(Prepared::Encrypted(key));
    }
    let Some(current) = identities.first() else {
        return Ok(Prepared::Plain { failed: None });
    };
    let empty = fs::metadata(database).map_or(true, |meta| meta.len() == 0);
    let result = if empty {
        start_encrypted(database, keys, current)
    } else {
        convert(database, keys, current, backup)
    };
    Ok(result.unwrap_or_else(|error| {
        log::warn!("could not encrypt the database: {}", error.code);
        Prepared::Plain {
            failed: Some("database_encrypt_failed"),
        }
    }))
}

fn failed(error: &dyn std::fmt::Display) -> CommandError {
    CommandError::new("database_encrypt_failed", error.to_string())
}

fn unlock_existing(
    database: &Path,
    keys: &dyn KeyStore,
    identities: &[Identity],
) -> Result<DbKey, Locked> {
    let stored = keys.db_key().unwrap_or_else(|error| {
        log::warn!("could not read the database key: {}", error.code);
        None
    });
    if let Some(key) = stored.as_deref().and_then(DbKey::parse) {
        if opens(database, &key) {
            return Ok(key);
        }
        log::warn!("the stored database key doesn't open the database");
    }
    if let Some(key) = read_wrapped(database, identities).filter(|key| opens(database, key)) {
        crate::error::warn_on_err("store the database key", keys.set_db_key(&key.0));
        log::info!("database key restored with the recovery key");
        return Ok(key);
    }
    Err(if wrapped_path(database).exists() {
        Locked::NeedsRecoveryKey
    } else {
        Locked::KeyLost
    })
}

/// A new (or empty) database: created encrypted when it is first opened.
fn start_encrypted(
    database: &Path,
    keys: &dyn KeyStore,
    current: &Identity,
) -> CommandResult<Prepared> {
    backup_crypto::remove_if_present(database).map_err(|error| failed(&error))?;
    let key = DbKey::generate().map_err(|error| failed(&error))?;
    keys.set_db_key(&key.0)?;
    write_wrapped(database, &key, current).map_err(|error| failed(&error))?;
    if let Some(parent) = database.parent() {
        fs::create_dir_all(parent).map_err(|error| failed(&error))?;
    }
    // Writes the first page, so the file is encrypted from now on.
    open_with(database, Some(&key))
        .and_then(|connection| connection.execute_batch("PRAGMA user_version = 0;"))
        .map_err(|error| failed(&error))?;
    log::info!("new database encrypted");
    Ok(Prepared::Encrypted(key))
}

fn convert(
    database: &Path,
    keys: &dyn KeyStore,
    current: &Identity,
    backup: &dyn Fn(&Identity) -> CommandResult<()>,
) -> CommandResult<Prepared> {
    log::info!("encrypting the database, one time");
    backup(current)?;
    let key = DbKey::generate().map_err(|error| failed(&error))?;
    keys.set_db_key(&key.0)?;
    write_wrapped(database, &key, current).map_err(|error| failed(&error))?;

    let encrypting = sibling(database, ENCRYPTING_SUFFIX);
    let counts = {
        let plain = open_with(database, None).map_err(|error| failed(&error))?;
        export(&plain, &encrypting, Some(&key)).map_err(|error| failed(&error))?;
        let counts = table_counts(&plain).map_err(|error| failed(&error))?;
        // Moves what the WAL holds into the file and removes the WAL, so the file is whole.
        plain
            .pragma_update_and_check(None, "journal_mode", "DELETE", |_| Ok(()))
            .map_err(|error| failed(&error))?;
        counts
    };
    if let Err(error) = check_copy(&encrypting, &key, &counts) {
        crate::error::warn_on_err(
            "remove the unchecked copy",
            backup_crypto::remove_if_present(&encrypting),
        );
        return Err(error);
    }

    let old = sibling(database, OLD_PLAIN_SUFFIX);
    fs::rename(database, &old).map_err(|error| failed(&error))?;
    if let Err(error) = fs::rename(&encrypting, database) {
        crate::error::warn_on_err("put the plain database back", fs::rename(&old, database));
        return Err(failed(&error));
    }
    for leftover in [old, sibling(database, "-wal"), sibling(database, "-shm")] {
        crate::error::warn_on_err(
            "remove the plain database",
            backup_crypto::remove_if_present(&leftover),
        );
    }
    log::info!("database encrypted, {} tables checked", counts.len());
    Ok(Prepared::Encrypted(key))
}

/// The new file opens with `key`, passes the full integrity check and holds every row.
fn check_copy(path: &Path, key: &DbKey, counts: &[(String, i64)]) -> CommandResult<()> {
    let connection = open_with(path, Some(key)).map_err(|error| failed(&error))?;
    let check: String = connection
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .map_err(|error| failed(&error))?;
    if check != "ok" {
        return Err(failed(&"the encrypted copy failed its integrity check"));
    }
    if table_counts(&connection).map_err(|error| failed(&error))? != counts {
        return Err(failed(&"the encrypted copy doesn't hold every row"));
    }
    Ok(())
}

/// A recovery key as typed or pasted (spaces, any case, or a saved key file's text) in the form
/// age reads; as packages/sync recovery-key.ts parseRecoveryKey.
pub fn normalize_recovery_key(text: &str) -> String {
    text.lines()
        .map(str::trim)
        .filter(|line| !line.starts_with('#'))
        .collect::<String>()
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect::<String>()
        .to_ascii_uppercase()
}

/// Opens a locked database with a recovery key typed in: the copy next to it gives the database
/// key, which goes back to Credential Manager, and the recovery key is kept too.
pub fn unlock_with(database: &Path, keys: &dyn KeyStore, typed: &str) -> CommandResult<DbKey> {
    let text = normalize_recovery_key(typed);
    let identity = Identity::from_str(&text).map_err(|_| {
        CommandError::new(
            "recovery_key_invalid",
            "That isn't a recovery key. It starts with AGE-SECRET-KEY-PQ-1",
        )
    })?;
    let key = read_wrapped(database, std::slice::from_ref(&identity))
        .filter(|key| opens(database, key))
        .ok_or_else(|| {
            CommandError::new(
                "recovery_key_wrong",
                "That recovery key doesn't open this PC's data. Try the key of the devices this PC synced with",
            )
        })?;
    keys.set_db_key(&key.0)?;
    keys.adopt_recovery_key(&text)?;
    log::info!("database unlocked with the recovery key");
    Ok(key)
}

/// Moves a locked database (and its key copy) aside as `avchetan.db.locked`, `.locked-2`, …,
/// so the app starts with a new one. Nothing is deleted.
pub fn move_aside(database: &Path) -> io::Result<PathBuf> {
    let mut target = sibling(database, LOCKED_SUFFIX);
    let mut number = 2;
    while target.exists() {
        target = sibling(database, &format!("{LOCKED_SUFFIX}-{number}"));
        number += 1;
    }
    for suffix in ["-wal", "-shm"] {
        let from = sibling(database, suffix);
        if from.exists() {
            fs::rename(&from, sibling(&target, suffix))?;
        }
    }
    let wrapped = wrapped_path(database);
    if wrapped.exists() {
        fs::rename(&wrapped, sibling(&target, WRAPPED_SUFFIX))?;
    }
    fs::rename(database, &target)?;
    Ok(target)
}

/// Today's local date as `YYYY-MM-DD`, for the name of the backup made before converting.
pub fn local_date() -> String {
    #[cfg(windows)]
    {
        let mut now = windows_sys::Win32::Foundation::SYSTEMTIME::default();
        // SAFETY: GetLocalTime only writes the struct it is given.
        unsafe { windows_sys::Win32::System::SystemInformation::GetLocalTime(&mut now) };
        format!("{:04}-{:02}-{:02}", now.wYear, now.wMonth, now.wDay)
    }
    #[cfg(not(windows))]
    {
        let days = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |since| since.as_secs() / 86_400) as i64;
        // Howard Hinnant's days-to-civil, in UTC: only for builds other than Windows.
        let z = days + 719_468;
        let era = z.div_euclid(146_097);
        let doe = z - era * 146_097;
        let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        let mp = (5 * doy + 2) / 153;
        let day = doy - (153 * mp + 2) / 5 + 1;
        let month = if mp < 10 { mp + 3 } else { mp - 9 };
        let year = yoe + era * 400 + i64::from(month <= 2);
        format!("{year:04}-{month:02}-{day:02}")
    }
}

#[cfg(test)]
mod tests {
    use std::cell::{Cell, RefCell};

    use super::*;

    #[derive(Default)]
    struct MemoryKeys {
        db_key: RefCell<Option<String>>,
        recovery: RefCell<Vec<Identity>>,
        adopted: RefCell<Vec<String>>,
    }

    impl KeyStore for MemoryKeys {
        fn db_key(&self) -> CommandResult<Option<String>> {
            Ok(self.db_key.borrow().clone())
        }
        fn set_db_key(&self, key: &str) -> CommandResult<()> {
            *self.db_key.borrow_mut() = Some(key.to_string());
            Ok(())
        }
        fn recovery_keys(&self) -> CommandResult<Vec<Identity>> {
            Ok(self.recovery.borrow().clone())
        }
        fn adopt_recovery_key(&self, text: &str) -> CommandResult<()> {
            self.adopted.borrow_mut().push(text.to_string());
            Ok(())
        }
    }

    fn with_recovery_key() -> (MemoryKeys, Identity) {
        let identity = Identity::generate();
        let keys = MemoryKeys::default();
        keys.recovery.borrow_mut().push(identity.clone());
        (keys, identity)
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("avchetan-dbcrypt-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    fn no_backup(_: &Identity) -> CommandResult<()> {
        Ok(())
    }

    /// A plain database like the app's: WAL, a few tables, rows still in the WAL.
    fn plain_database(path: &Path) -> Connection {
        let connection = Connection::open(path).expect("open");
        connection
            .pragma_update_and_check(None, "journal_mode", "WAL", |_| Ok(()))
            .expect("wal");
        connection
            .execute_batch(
                "CREATE TABLE raw_logs (id TEXT PRIMARY KEY, body TEXT);
                 CREATE TABLE tags (id TEXT, name TEXT);
                 CREATE INDEX tags_name ON tags (name);
                 PRAGMA user_version = 17;",
            )
            .expect("schema");
        for index in 0..500 {
            connection
                .execute(
                    "INSERT INTO raw_logs VALUES (?1, 'made-up entry')",
                    [format!("id-{index}")],
                )
                .expect("insert");
        }
        connection
            .execute("INSERT INTO tags VALUES ('t', 'walk')", [])
            .expect("insert");
        connection
    }

    fn count(path: &Path, key: Option<&DbKey>) -> i64 {
        open_with(path, key)
            .expect("open")
            .query_row("SELECT count(*) FROM raw_logs", [], |row| row.get(0))
            .expect("count")
    }

    #[test]
    fn waits_for_a_recovery_key_before_encrypting() {
        let dir = temp_dir("waits");
        let database = dir.join("avchetan.db");
        drop(plain_database(&database));
        let keys = MemoryKeys::default();

        assert_eq!(
            prepare(&database, &keys, &no_backup),
            Ok(Prepared::Plain { failed: None })
        );
        assert!(!is_encrypted_file(&database).expect("read"));
        assert!(keys.db_key.borrow().is_none());
        fs::remove_dir_all(dir).expect("clean up");
    }

    #[test]
    fn a_new_database_starts_encrypted() {
        let dir = temp_dir("new");
        let database = dir.join("avchetan.db");
        let (keys, recovery) = with_recovery_key();

        let Ok(Prepared::Encrypted(key)) = prepare(&database, &keys, &no_backup) else {
            panic!("not encrypted");
        };
        assert!(is_encrypted_file(&database).expect("read"));
        assert_eq!(keys.db_key.borrow().as_deref(), Some(key.0.as_str()));
        assert_eq!(read_wrapped(&database, &[recovery]), Some(key.clone()));
        assert!(open_with(&database, None)
            .and_then(|connection| connection.query_row(
                "SELECT count(*) FROM sqlite_master",
                [],
                |row| row.get::<_, i64>(0)
            ))
            .is_err());
        assert!(opens(&database, &key));
        fs::remove_dir_all(dir).expect("clean up");
    }

    #[test]
    fn converts_a_plain_database_after_a_backup() {
        let dir = temp_dir("convert");
        let database = dir.join("avchetan.db");
        drop(plain_database(&database));
        let (keys, _) = with_recovery_key();
        let backups = Cell::new(0);
        let backup = |_: &Identity| {
            assert!(
                !is_encrypted_file(&database).expect("read"),
                "backup comes first"
            );
            backups.set(backups.get() + 1);
            Ok(())
        };

        let Ok(Prepared::Encrypted(key)) = prepare(&database, &keys, &backup) else {
            panic!("not encrypted");
        };
        assert_eq!(backups.get(), 1);
        assert!(is_encrypted_file(&database).expect("read"));
        assert_eq!(count(&database, Some(&key)), 500);
        let connection = open_with(&database, Some(&key)).expect("open");
        let version: i64 = connection
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("version");
        assert_eq!(version, 17);
        let index: i64 = connection
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE name = 'tags_name'",
                [],
                |row| row.get(0),
            )
            .expect("index");
        assert_eq!(index, 1);
        for leftover in [OLD_PLAIN_SUFFIX, ENCRYPTING_SUFFIX] {
            assert!(!sibling(&database, leftover).exists(), "{leftover} left");
        }
        drop(connection);
        fs::remove_dir_all(dir).expect("clean up");
    }

    #[test]
    fn a_failed_backup_keeps_the_plain_database() {
        let dir = temp_dir("failed");
        let database = dir.join("avchetan.db");
        drop(plain_database(&database));
        let (keys, _) = with_recovery_key();
        let backup = |_: &Identity| Err(CommandError::new("backup_failed", "made-up failure"));

        assert_eq!(
            prepare(&database, &keys, &backup),
            Ok(Prepared::Plain {
                failed: Some("database_encrypt_failed")
            })
        );
        assert!(!is_encrypted_file(&database).expect("read"));
        assert_eq!(count(&database, None), 500);
        fs::remove_dir_all(dir).expect("clean up");
    }

    #[test]
    fn the_recovery_key_brings_a_lost_database_key_back() {
        let dir = temp_dir("lost");
        let database = dir.join("avchetan.db");
        drop(plain_database(&database));
        let (keys, recovery) = with_recovery_key();
        let Ok(Prepared::Encrypted(key)) = prepare(&database, &keys, &no_backup) else {
            panic!("not encrypted");
        };

        // Windows reinstalled, recovery key still held (say, on a PC that re-paired first).
        let after = MemoryKeys::default();
        after.recovery.borrow_mut().push(recovery.clone());
        assert_eq!(
            prepare(&database, &after, &no_backup),
            Ok(Prepared::Encrypted(key.clone()))
        );
        assert_eq!(after.db_key.borrow().as_deref(), Some(key.0.as_str()));

        // Nothing held at all: the typed key opens it.
        let bare = MemoryKeys::default();
        assert_eq!(
            prepare(&database, &bare, &no_backup),
            Err(Locked::NeedsRecoveryKey)
        );
        let wrong = unlock_with(
            &database,
            &bare,
            &Identity::generate().to_string().expose_secret_for_test(),
        );
        assert_eq!(wrong.expect_err("wrong key").code, "recovery_key_wrong");
        assert_eq!(
            unlock_with(&database, &bare, "not a key")
                .expect_err("invalid")
                .code,
            "recovery_key_invalid"
        );
        let typed = spaced_lowercase(&recovery);
        assert_eq!(unlock_with(&database, &bare, &typed).expect("unlock"), key);
        assert_eq!(bare.db_key.borrow().as_deref(), Some(key.0.as_str()));
        assert_eq!(bare.adopted.borrow().len(), 1);
        fs::remove_dir_all(dir).expect("clean up");
    }

    /// A key as someone might type it: lower case, in groups of five.
    fn spaced_lowercase(identity: &Identity) -> String {
        let text = identity
            .to_string()
            .expose_secret_for_test()
            .to_ascii_lowercase();
        text.as_bytes()
            .chunks(5)
            .map(|chunk| std::str::from_utf8(chunk).expect("ascii"))
            .collect::<Vec<_>>()
            .join(" ")
    }

    trait ExposeForTest {
        fn expose_secret_for_test(&self) -> String;
    }

    impl ExposeForTest for age::secrecy::SecretString {
        fn expose_secret_for_test(&self) -> String {
            use age::secrecy::ExposeSecret;
            self.expose_secret().to_string()
        }
    }

    #[test]
    fn without_the_key_copy_only_starting_fresh_is_left() {
        let dir = temp_dir("fresh");
        let database = dir.join("avchetan.db");
        let (keys, _) = with_recovery_key();
        assert!(matches!(
            prepare(&database, &keys, &no_backup),
            Ok(Prepared::Encrypted(_))
        ));
        fs::remove_file(wrapped_path(&database)).expect("remove");

        let bare = MemoryKeys::default();
        assert_eq!(prepare(&database, &bare, &no_backup), Err(Locked::KeyLost));
        let aside = move_aside(&database).expect("move aside");
        assert!(aside.ends_with("avchetan.db.locked"));
        assert!(!database.exists());
        assert_eq!(
            prepare(&database, &bare, &no_backup),
            Ok(Prepared::Plain { failed: None })
        );
        fs::write(&database, b"x").expect("write");
        assert!(move_aside(&database)
            .expect("again")
            .ends_with("avchetan.db.locked-2"));
        fs::remove_dir_all(dir).expect("clean up");
    }

    #[test]
    fn follows_a_new_recovery_key() {
        let dir = temp_dir("rewrap");
        let database = dir.join("avchetan.db");
        let (keys, old) = with_recovery_key();
        let Ok(Prepared::Encrypted(key)) = prepare(&database, &keys, &no_backup) else {
            panic!("not encrypted");
        };
        let new = Identity::generate();
        keys.recovery.borrow_mut().insert(0, new.clone());

        assert!(matches!(
            prepare(&database, &keys, &no_backup),
            Ok(Prepared::Encrypted(_))
        ));
        assert_eq!(
            read_wrapped(&database, std::slice::from_ref(&new)),
            Some(key.clone())
        );
        assert_eq!(read_wrapped(&database, &[old]), None);
        // Checked, then moved into place: no partial copy is left behind.
        assert!(!sibling(&wrapped_path(&database), ".partial").exists());
        assert!(!ensure_wrapped(&database, &key, &new).expect("again"));
        fs::remove_dir_all(dir).expect("clean up");
    }

    #[test]
    fn finishes_or_undoes_an_interrupted_swap() {
        let dir = temp_dir("swap");
        let database = dir.join("avchetan.db");
        let old = sibling(&database, OLD_PLAIN_SUFFIX);
        // Crashed between the two renames: the plain file goes back.
        drop(plain_database(&old));
        fs::write(sibling(&database, ENCRYPTING_SUFFIX), b"half made").expect("write");
        recover_interrupted(&database).expect("recover");
        assert_eq!(count(&database, None), 500);
        assert!(!old.exists());
        assert!(!sibling(&database, ENCRYPTING_SUFFIX).exists());

        // Crashed after both: the checked new file stays, the old one goes.
        fs::copy(&database, &old).expect("copy");
        recover_interrupted(&database).expect("recover");
        assert!(database.exists() && !old.exists());
        fs::remove_dir_all(dir).expect("clean up");
    }

    #[test]
    fn exports_a_plain_copy_of_an_encrypted_database() {
        let dir = temp_dir("export");
        let database = dir.join("avchetan.db");
        drop(plain_database(&database));
        let (keys, _) = with_recovery_key();
        let Ok(Prepared::Encrypted(key)) = prepare(&database, &keys, &no_backup) else {
            panic!("not encrypted");
        };

        let source = open_with(&database, Some(&key)).expect("open");
        export(&source, &dir.join("plain.db"), None).expect("export");
        assert!(source.is_autocommit());
        assert!(!is_encrypted_file(&dir.join("plain.db")).expect("read"));
        assert_eq!(count(&dir.join("plain.db"), None), 500);
        drop(source);
        fs::remove_dir_all(dir).expect("clean up");
    }

    #[test]
    fn reads_typed_keys_like_the_typescript_side() {
        assert_eq!(
            normalize_recovery_key("# created: made-up\nage-secret-key-pq-1 abcde\n  fghij \n"),
            "AGE-SECRET-KEY-PQ-1ABCDEFGHIJ"
        );
    }

    #[test]
    fn tells_plain_from_encrypted_files() {
        let dir = temp_dir("header");
        assert!(!is_encrypted_file(&dir.join("missing.db")).expect("missing"));
        fs::write(dir.join("empty.db"), b"").expect("write");
        assert!(!is_encrypted_file(&dir.join("empty.db")).expect("empty"));
        fs::write(dir.join("random.db"), [7u8; 4096]).expect("write");
        assert!(is_encrypted_file(&dir.join("random.db")).expect("random"));
        fs::remove_dir_all(dir).expect("clean up");
    }

    #[test]
    fn keys_never_print() {
        let key = DbKey::generate().expect("key");
        assert_eq!(format!("{key:?}"), "DbKey(…)");
        assert_eq!(DbKey::parse(&key.0), Some(key));
        assert_eq!(DbKey::parse("x'00'"), None);
    }
}
