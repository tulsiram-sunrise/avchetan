//! The database's files: opening, plain or encrypted, the key's encrypted copy beside it, and
//! moving files aside.

use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};

use age::pq::Identity;
use rusqlite::Connection;

use super::{
    DbKey, ENCRYPTING_SUFFIX, LOCKED_SUFFIX, OLD_PLAIN_SUFFIX, SQLITE_HEADER, WRAPPED_SUFFIX,
};
use crate::backup_crypto;

pub(super) fn sibling(path: &Path, suffix: &str) -> PathBuf {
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
pub(super) fn opens(path: &Path, key: &DbKey) -> bool {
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
pub(super) fn table_counts(connection: &Connection) -> rusqlite::Result<Vec<(String, i64)>> {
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
pub(super) fn write_wrapped(database: &Path, key: &DbKey, recovery: &Identity) -> io::Result<()> {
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
pub(super) fn read_key_file(path: &Path, identities: &[Identity]) -> Option<DbKey> {
    let bytes = fs::read(path).ok()?;
    let plain = backup_crypto::decrypt_bytes(&bytes, identities).ok()?;
    DbKey::parse(std::str::from_utf8(&plain).ok()?)
}

/// The database key in the copy next to the database, if any of `identities` opens it.
pub(super) fn read_wrapped(database: &Path, identities: &[Identity]) -> Option<DbKey> {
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
pub(super) fn recover_interrupted(database: &Path) -> io::Result<()> {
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
