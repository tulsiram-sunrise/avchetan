//! Backups and exports on disk (docs/product/advancements.md §8). The webview decides
//! when to back up and what to export; these commands only touch files.

use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::backup_crypto::{self, TempFile};
use crate::commands::db::DbState;
use crate::db_crypt::{self, DbKey};
use crate::error::{CommandError, CommandResult};
use crate::export_zip;

const BACKUP_PREFIX: &str = "avchetan-";
/// A backup made before v0.6.0: plain, still listed and pruned in the normal way.
const PLAIN_BACKUP_SUFFIX: &str = ".db";
/// From v0.6.0 every new backup is encrypted to the recovery key (security spec §10).
const BACKUP_SUFFIX: &str = ".db.age";
const EXPORTS_FOLDER: &str = "Avchetan exports";

fn io_failed(code: &'static str) -> impl Fn(std::io::Error) -> CommandError {
    move |error| CommandError::new(code, error.to_string())
}

fn backups_dir(state: &DbState) -> PathBuf {
    backups_dir_of(state.path())
}

fn backups_dir_of(database: &Path) -> PathBuf {
    database
        .parent()
        .map_or_else(|| PathBuf::from("backups"), |dir| dir.join("backups"))
}

/// A backup's name, read: the device tag (`pc-3f9a`, none before Day 16), its date, and whether
/// it is encrypted (`.db.age`) or a plain `.db` from before v0.6.0.
struct BackupName<'a> {
    tag: Option<&'a str>,
    date: &'a str,
    encrypted: bool,
}

fn parse_backup_name(name: &str) -> Option<BackupName<'_>> {
    let (rest, encrypted) = match name.strip_suffix(BACKUP_SUFFIX) {
        Some(rest) => (rest, true),
        None => (name.strip_suffix(PLAIN_BACKUP_SUFFIX)?, false),
    };
    let rest = rest.strip_prefix(BACKUP_PREFIX)?;
    let date_at = rest.len().checked_sub(10)?;
    let date = rest.get(date_at..)?;
    if !is_date(date) {
        return None;
    }
    let tag = match rest.get(..date_at)? {
        "" => None,
        prefix => Some(prefix.strip_suffix('-').filter(|tag| is_tag(tag))?),
    };
    Some(BackupName {
        tag,
        date,
        encrypted,
    })
}

/// `pc-3f9a`: the device's kind and 4 hex digits of its ID (packages/db `backupTag`).
fn is_tag(tag: &str) -> bool {
    let Some((kind, id)) = tag.split_once('-') else {
        return false;
    };
    !kind.is_empty()
        && kind.chars().all(|c| c.is_ascii_lowercase())
        && id.len() == 4
        && id.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f'))
}

/// `avchetan-<tag>-YYYY-MM-DD.db.age`, the name of a new backup: tagged with the device that
/// made it (Day 16), dated so names sort by age, and unable to escape the folder.
fn is_encrypted_backup_name(name: &str) -> bool {
    parse_backup_name(name).is_some_and(|parsed| parsed.encrypted && parsed.tag.is_some())
}

/// Any backup: a new one, or a date-only one from before (plain before v0.6.0).
fn is_backup_name(name: &str) -> bool {
    parse_backup_name(name).is_some()
}

/// The backups to delete once `name` is made, keeping the newest `keep`: only this device's own
/// and untagged ones from before, dated up to `name`'s day, so a file from a clock that ran ahead
/// is never taken for the newest. With `encrypted_only` (the chosen folder), plain `.db` files
/// are never touched. Same rule as packages/db `backupsToPrune` (Day 16 security review).
fn backups_to_prune(
    names: &[String],
    name: &str,
    keep: usize,
    encrypted_only: bool,
) -> Vec<String> {
    let Some(made) = parse_backup_name(name) else {
        return Vec::new();
    };
    let mut candidates: Vec<(&str, &str, bool)> =
        names
            .iter()
            .filter_map(|candidate| {
                let parsed = parse_backup_name(candidate)?;
                let own = parsed.tag.is_some() && parsed.tag == made.tag;
                let ours = own || parsed.tag.is_none();
                (ours && parsed.date <= made.date && (parsed.encrypted || !encrypted_only))
                    .then_some((candidate.as_str(), parsed.date, own))
            })
            .collect();
    candidates.sort_by(|a, b| b.1.cmp(a.1).then(b.2.cmp(&a.2)));
    candidates
        .into_iter()
        .skip(keep)
        .map(|(candidate, _, _)| candidate.to_owned())
        .collect()
}

fn is_date(date: &str) -> bool {
    date.len() == 10
        && date.char_indices().all(|(index, c)| {
            if index == 4 || index == 7 {
                c == '-'
            } else {
                c.is_ascii_digit()
            }
        })
}

/// Device names Windows keeps for itself, with or without an extension (`NUL.csv` too).
const WINDOWS_RESERVED: [&str; 22] = [
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// A plain file or folder name: no separators, no `..`, nothing Windows reserves.
fn is_plain_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or("").trim_end();
    !name.is_empty()
        && name.len() <= 120
        && name != "."
        && name != ".."
        && !name.ends_with('.')
        && !name.ends_with(' ')
        && !WINDOWS_RESERVED
            .iter()
            .any(|reserved| stem.eq_ignore_ascii_case(reserved))
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ' '))
}

/// The kinds of file an export writes: the JSON of everything, a CSV per table, a note.
/// Nothing that runs when opened (`.bat`, `.lnk`, `.html`), whatever the webview asks for.
fn is_export_file_name(name: &str) -> bool {
    is_plain_name(name)
        && [".json", ".csv", ".md"]
            .iter()
            .any(|extension| name.to_ascii_lowercase().ends_with(extension))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFile {
    name: String,
    size_bytes: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupList {
    folder: String,
    /// Newest first.
    files: Vec<BackupFile>,
    /// Why the copy to the chosen folder didn't happen; `None` when it did or none is chosen.
    folder_problem: Option<&'static str>,
}

fn list_backups(dir: &Path) -> CommandResult<Vec<BackupFile>> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(io_failed("backup_failed")(error)),
    };
    let mut files: Vec<BackupFile> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let size_bytes = entry.metadata().ok()?.len();
            is_backup_name(&name).then_some(BackupFile { name, size_bytes })
        })
        .collect();
    files.sort_by(|a, b| b.name.cmp(&a.name));
    Ok(files)
}

#[tauri::command(async)]
pub fn backup_list(state: State<'_, DbState>) -> CommandResult<BackupList> {
    let dir = backups_dir(&state);
    Ok(BackupList {
        folder: dir.display().to_string(),
        files: list_backups(&dir)?,
        folder_problem: None,
    })
}

/// Copies the database to `name`, encrypted to the recovery key (unless that file exists and
/// `replace` is false), then keeps only the newest `keep` backups. Without a recovery key it
/// makes none (`backup_needs_recovery_key`): never a plain copy. With `copy_to` (the folder the
/// person picked, security spec §11) the newest encrypted backup is copied there too; a problem
/// with that folder is reported in `folder_problem`, never as a failed backup.
#[tauri::command(async)]
pub fn backup_create(
    state: State<'_, DbState>,
    name: String,
    keep: usize,
    replace: bool,
    copy_to: Option<String>,
) -> CommandResult<BackupList> {
    if !is_encrypted_backup_name(&name) || keep == 0 {
        return Err(CommandError::new("backup_invalid", "Invalid backup name"));
    }
    let dir = backups_dir(&state);
    fs::create_dir_all(&dir).map_err(io_failed("backup_failed"))?;
    let target = dir.join(&name);
    if replace || !target.exists() {
        let key = backup_crypto::current_identity()?;
        write_checked_backup(state.path(), state.key()?.as_ref(), &dir, &name, &key)?;
    }
    let names: Vec<String> = list_backups(&dir)?
        .into_iter()
        .map(|file| file.name)
        .collect();
    for old in backups_to_prune(&names, &name, keep, false) {
        fs::remove_file(dir.join(old)).map_err(io_failed("backup_failed"))?;
    }
    let files = list_backups(&dir)?;
    let folder_problem = copy_to
        .and_then(|folder| copy_to_folder(&dir, Path::new(&folder), &name, keep, replace).err());
    Ok(BackupList {
        folder: dir.display().to_string(),
        files,
        folder_problem,
    })
}

/// Copies `name` from `backups` to the chosen `folder` unless it is there already (or `replace`),
/// then keeps the newest `keep` encrypted backups there. Only encrypted backups are ever written
/// to or removed from that folder; nothing else in it is touched. The folder is never created: a
/// missing one is an unplugged drive or a moved folder, shown in Your data.
fn copy_to_folder(
    backups: &Path,
    folder: &Path,
    name: &str,
    keep: usize,
    replace: bool,
) -> Result<(), &'static str> {
    if !folder.is_absolute() || !folder.is_dir() {
        return Err("backup_folder_missing");
    }
    let source = backups.join(name);
    if !source.is_file() {
        return Ok(());
    }
    let target = folder.join(name);
    if replace || !target.exists() {
        let partial = folder.join(format!("{name}.partial"));
        fs::copy(&source, &partial)
            .and_then(|_| fs::rename(&partial, &target))
            .map_err(|_| {
                // Best effort: a half-written copy on a full or unplugged drive.
                let _ = fs::remove_file(&partial);
                "backup_folder_failed"
            })?;
    }
    let copies: Vec<String> = fs::read_dir(folder)
        .map_err(|_| "backup_folder_failed")?
        .filter_map(Result::ok)
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| is_backup_name(name))
        .collect();
    // Only this PC's own copies (and date-only ones from before), never one dated ahead.
    for old in backups_to_prune(&copies, name, keep, true) {
        fs::remove_file(folder.join(old)).map_err(|_| "backup_folder_failed")?;
    }
    Ok(())
}

/// Asks which folder backups are also saved to; the full path, or `None` when cancelled.
#[tauri::command(async)]
pub fn backup_folder_pick(app: AppHandle, window: WebviewWindow) -> CommandResult<Option<String>> {
    let Some(chosen) = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Also save backups to")
        .blocking_pick_folder()
    else {
        return Ok(None);
    };
    let path = chosen
        .into_path()
        .map_err(|error| CommandError::new("backup_folder_failed", error.to_string()))?;
    Ok(Some(path.display().to_string()))
}

/// The integrity check and the number of entries of the SQLite file at `path`; `None` when
/// it can't be opened or fails the check.
fn checked_entry_count(path: &Path) -> Option<i64> {
    let connection = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    let check: String = connection
        .query_row("PRAGMA quick_check", [], |row| row.get(0))
        .ok()?;
    if check != "ok" {
        return None;
    }
    connection
        .query_row("SELECT count(*) FROM raw_logs", [], |row| row.get(0))
        .ok()
}

/// The backup made before this PC's database is encrypted (security spec §13): today's, made
/// again, so it holds everything up to now. Its older ones are pruned by the next daily backup.
pub fn backup_before_encrypting(
    database: &Path,
    recovery: &age::pq::Identity,
) -> CommandResult<()> {
    let dir = backups_dir_of(database);
    fs::create_dir_all(&dir).map_err(io_failed("backup_failed"))?;
    let name = before_encrypting_name(database, &crate::db_crypt::local_date());
    write_checked_backup(database, None, &dir, &name, recovery)
}

/// The name of the backup made before encrypting: this PC's daily name, with its device tag
/// (`avchetan-pc-3f9a-2026-12-07.db.age`, as `backupFileName` makes it), so it replaces that
/// day's backup instead of sitting beside it under the date-only name from before Day 16.
/// Found on the v0.6.0 test build. The database is still plain here, so the ID can be read.
fn before_encrypting_name(database: &Path, date: &str) -> String {
    let tag = Connection::open_with_flags(database, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .ok()
        .and_then(|connection| {
            connection
                .query_row(
                    "SELECT value FROM sync_state WHERE key = 'device_id'",
                    [],
                    |row| row.get::<_, String>(0),
                )
                .ok()
        })
        .map(|id| pc_tag(&id))
        .filter(|tag| is_tag(tag));
    match tag {
        Some(tag) => format!("{BACKUP_PREFIX}{tag}-{date}{BACKUP_SUFFIX}"),
        // No ID yet (it is written at the first start): the date-only name is still recognised.
        None => format!("{BACKUP_PREFIX}{date}{BACKUP_SUFFIX}"),
    }
}

/// `backupTag('pc', id)` in packages/db: the kind and the last 4 hex digits of the ID.
fn pc_tag(device_id: &str) -> String {
    let hex: String = device_id.chars().filter(|c| *c != '-').collect();
    let last = hex.get(hex.len().saturating_sub(4)..).unwrap_or("");
    format!("pc-{}", last.to_ascii_lowercase())
}

/// One backup: a plain copy exported on its own connection (consistent while the windows keep
/// using theirs; plain even when the database is encrypted, so the recovery key alone opens the
/// backup), encrypted to `key`'s public half, then **checked by opening it** (decrypted,
/// integrity-checked, entries counted) before the rename makes it appear whole. The plain copies
/// live only for those steps. A copy that fails the check is kept aside as `<name>.failed`, and
/// the older backups stay (security spec §10).
fn write_checked_backup(
    database: &Path,
    db_key: Option<&DbKey>,
    dir: &Path,
    name: &str,
    key: &age::pq::Identity,
) -> CommandResult<()> {
    let failed =
        |error: &dyn std::fmt::Display| CommandError::new("backup_failed", error.to_string());
    let partial = dir.join(format!("{name}.partial"));
    backup_crypto::remove_if_present(&partial).map_err(|error| failed(&error))?;
    backup_crypto::remove_plain_leftovers(dir).map_err(|error| failed(&error))?;
    let plain =
        TempFile::new(dir.join(format!("{name}.plain.partial"))).map_err(|error| failed(&error))?;
    let connection = db_crypt::open_with(database, db_key).map_err(|error| failed(&error))?;
    db_crypt::export(&connection, plain.path(), None).map_err(|error| failed(&error))?;
    drop(connection);
    let entries = checked_entry_count(plain.path())
        .ok_or_else(|| CommandError::new("backup_failed", "The copy failed its integrity check"))?;
    backup_crypto::encrypt_file(plain.path(), &partial, &key.to_public())
        .map_err(|error| failed(&error))?;
    drop(plain);

    let opened =
        TempFile::new(dir.join(format!("{name}.check.partial"))).map_err(|error| failed(&error))?;
    let matches = backup_crypto::decrypt_file(&partial, opened.path(), std::slice::from_ref(key))
        .is_ok()
        && checked_entry_count(opened.path()) == Some(entries);
    drop(opened);
    if !matches {
        fs::rename(&partial, dir.join(format!("{name}.failed"))).map_err(|error| failed(&error))?;
        return Err(CommandError::new(
            "backup_check_failed",
            "A new backup didn't open correctly, so the earlier ones were kept",
        ));
    }
    fs::rename(&partial, dir.join(name)).map_err(|error| failed(&error))
}

#[derive(Deserialize)]
pub struct ExportFile {
    name: String,
    content: String,
}

#[derive(Serialize)]
pub struct ExportResult {
    folder: String,
}

/// Writes the export into `Documents/Avchetan exports/<folder>/` and returns that folder.
#[tauri::command(async)]
pub fn export_write(
    app: AppHandle,
    folder: String,
    files: Vec<ExportFile>,
) -> CommandResult<ExportResult> {
    if !is_plain_name(&folder) || files.iter().any(|file| !is_export_file_name(&file.name)) {
        return Err(CommandError::new(
            "export_invalid",
            "Invalid export file name",
        ));
    }
    let documents = app
        .path()
        .document_dir()
        .map_err(|error| CommandError::new("export_failed", error.to_string()))?;
    let dir = documents.join(EXPORTS_FOLDER).join(&folder);
    fs::create_dir_all(&dir).map_err(io_failed("export_failed"))?;
    for file in files {
        fs::write(dir.join(&file.name), file.content).map_err(io_failed("export_failed"))?;
    }
    Ok(ExportResult {
        folder: dir.display().to_string(),
    })
}

#[derive(Serialize)]
pub struct ExportZipResult {
    file: String,
}

/// Writes the export as one AES-256 ZIP locked with the recovery key (security spec §12) into
/// `Documents/Avchetan exports/<name>.zip` and returns its path. The key is read here from
/// Credential Manager; the webview never passes it.
#[tauri::command(async)]
pub fn export_write_zip(
    app: AppHandle,
    name: String,
    files: Vec<ExportFile>,
) -> CommandResult<ExportZipResult> {
    if !is_plain_name(&name) || files.iter().any(|file| !is_export_file_name(&file.name)) {
        return Err(CommandError::new(
            "export_invalid",
            "Invalid export file name",
        ));
    }
    let key = backup_crypto::recovery_key_texts()?
        .into_iter()
        .next()
        .ok_or_else(|| {
            CommandError::new(
                "export_needs_recovery_key",
                "Encrypted exports need your recovery key",
            )
        })?;
    let documents = app
        .path()
        .document_dir()
        .map_err(|error| CommandError::new("export_failed", error.to_string()))?;
    let dir = documents.join(EXPORTS_FOLDER);
    fs::create_dir_all(&dir).map_err(io_failed("export_failed"))?;
    let out = dir.join(format!("{name}.zip"));
    let files: Vec<(String, String)> = files
        .into_iter()
        .map(|file| (file.name, file.content))
        .collect();
    let modified = export_zip::time_in_name(&name).unwrap_or_default();
    export_zip::write_locked_zip(&out, &files, &key, modified)
        .map_err(io_failed("export_failed"))?;
    Ok(ExportZipResult {
        file: out.display().to_string(),
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DataFolder {
    Backups,
    Exports,
    Logs,
}

/// Opens the backups, exports or log folder in the file manager.
#[tauri::command(async)]
pub fn data_folder_open(
    app: AppHandle,
    state: State<'_, DbState>,
    folder: DataFolder,
) -> CommandResult<()> {
    let dir = match folder {
        DataFolder::Backups => backups_dir(&state),
        DataFolder::Exports => app
            .path()
            .document_dir()
            .map_err(|error| CommandError::new("open_failed", error.to_string()))?
            .join(EXPORTS_FOLDER),
        DataFolder::Logs => app
            .path()
            .app_log_dir()
            .map_err(|error| CommandError::new("open_failed", error.to_string()))?,
    };
    fs::create_dir_all(&dir).map_err(io_failed("open_failed"))?;
    app.opener()
        .open_path(dir.display().to_string(), None::<&str>)
        .map_err(|error| CommandError::new("open_failed", error.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_the_backup_before_encrypting_with_this_pcs_tag() {
        let dir = std::env::temp_dir().join(format!("avchetan-before-name-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let database = dir.join("avchetan.db");
        let _ = fs::remove_file(&database);
        let connection = Connection::open(&database).unwrap();
        connection
            .execute_batch("CREATE TABLE sync_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);")
            .unwrap();

        // No ID yet: the date-only name, which is still recognised.
        assert_eq!(
            before_encrypting_name(&database, "2026-12-07"),
            "avchetan-2026-12-07.db.age"
        );

        connection
            .execute(
                "INSERT INTO sync_state VALUES ('device_id', '0193A1B2-C3D4-7E5F-8A9B-0C1D2E3F3F9A')",
                [],
            )
            .unwrap();
        drop(connection);
        let name = before_encrypting_name(&database, "2026-12-07");
        assert_eq!(name, "avchetan-pc-3f9a-2026-12-07.db.age");
        assert!(is_encrypted_backup_name(&name));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn accepts_only_dated_backup_names() {
        assert!(is_backup_name("avchetan-2026-11-03.db"));
        assert!(is_backup_name("avchetan-2026-11-03.db.age"));
        assert!(is_backup_name("avchetan-pc-3f9a-2026-11-03.db.age"));
        assert!(is_encrypted_backup_name(
            "avchetan-pc-3f9a-2026-11-03.db.age"
        ));
        assert!(!is_encrypted_backup_name("avchetan-2026-11-03.db.age"));
        assert!(!is_encrypted_backup_name("avchetan-pc-3f9a-2026-11-03.db"));
        assert!(!is_backup_name("avchetan-PC-3f9a-2026-11-03.db.age"));
        assert!(!is_backup_name("avchetan-pc-3f9-2026-11-03.db.age"));
        assert!(!is_backup_name("avchetan-pc-../-2026-11-03.db.age"));
        assert!(!is_backup_name("avchetan--2026-11-03.db.age"));
        assert!(!is_backup_name("avchetan-2026-11-03.db.age.failed"));
        assert!(!is_backup_name("avchetan-2026-11-03.db.age.partial"));
        assert!(!is_backup_name("avchetan-2026-11-3.db"));
        assert!(!is_backup_name("avchetan-../../x.db"));
        assert!(!is_backup_name("avchetan.db"));
    }

    #[test]
    fn prunes_only_its_own_backups_and_never_one_dated_ahead() {
        let names: Vec<String> = [
            "avchetan-pc-3f9a-2026-12-04.db.age",
            "avchetan-pc-3f9a-2026-12-03.db.age",
            "avchetan-pc-3f9a-2026-12-02.db.age",
            "avchetan-phone-ab12-2026-12-01.db.age",
            "avchetan-pc-3f9a-2099-01-01.db.age",
            "avchetan-2026-12-02.db",
            "avchetan-2026-12-01.db.age",
        ]
        .map(String::from)
        .to_vec();
        let made = "avchetan-pc-3f9a-2026-12-04.db.age";

        assert_eq!(
            backups_to_prune(&names, made, 2, false),
            [
                "avchetan-pc-3f9a-2026-12-02.db.age",
                "avchetan-2026-12-02.db",
                "avchetan-2026-12-01.db.age"
            ]
        );
        assert_eq!(
            backups_to_prune(&names, made, 2, true),
            [
                "avchetan-pc-3f9a-2026-12-02.db.age",
                "avchetan-2026-12-01.db.age"
            ]
        );
    }

    #[test]
    fn writes_an_encrypted_backup_that_opens_and_leaves_no_plain_copy() {
        backs_up(None, "plain");
    }

    /// The PC's database is encrypted with its own key (security spec §13); the backup inside the
    /// age file is plain SQLite, so the recovery key alone opens it.
    #[test]
    fn backs_up_an_encrypted_database_as_a_plain_copy_inside() {
        let db_key = DbKey::generate().expect("key");
        backs_up(Some(&db_key), "sqlcipher");
    }

    fn backs_up(db_key: Option<&DbKey>, name: &str) {
        let dir =
            std::env::temp_dir().join(format!("avchetan-backup-{name}-{}", std::process::id()));
        fs::create_dir_all(&dir).expect("temp dir");
        let database = dir.join("avchetan.db");
        let connection = db_crypt::open_with(&database, db_key).expect("database");
        connection
            .execute_batch(
                "CREATE TABLE raw_logs (id TEXT, content TEXT);
                 INSERT INTO raw_logs VALUES ('1', 'made up'), ('2', 'also made up');",
            )
            .expect("entries");
        drop(connection);
        let backups = dir.join("backups");
        fs::create_dir_all(&backups).expect("backups dir");
        let key = age::pq::Identity::generate();
        let name = "avchetan-2026-12-04.db.age";

        write_checked_backup(&database, db_key, &backups, name, &key).expect("backup");
        assert_eq!(
            db_crypt::is_encrypted_file(&database).expect("read"),
            db_key.is_some()
        );

        let mut left: Vec<String> = fs::read_dir(&backups)
            .expect("list")
            .map(|entry| {
                entry
                    .expect("entry")
                    .file_name()
                    .into_string()
                    .expect("name")
            })
            .collect();
        left.sort();
        assert_eq!(left, [name]);
        let opened = dir.join("opened.db");
        backup_crypto::decrypt_file(&backups.join(name), &opened, &[key]).expect("decrypt");
        assert!(!db_crypt::is_encrypted_file(&opened).expect("read"));
        assert_eq!(checked_entry_count(&opened), Some(2));
        fs::remove_dir_all(&dir).expect("clean up");
    }

    #[test]
    fn copies_to_the_chosen_folder_and_keeps_only_the_newest_there() {
        let dir = std::env::temp_dir().join(format!("avchetan-folder-{}", std::process::id()));
        let backups = dir.join("backups");
        let folder = dir.join("usb");
        fs::create_dir_all(&backups).expect("backups dir");
        fs::create_dir_all(&folder).expect("folder");
        for day in ["01", "02", "03"] {
            let name = format!("avchetan-2026-12-{day}.db.age");
            fs::write(folder.join(&name), "older copy").expect("older copy");
        }
        fs::write(
            folder.join("avchetan-2026-11-01.db"),
            "plain, not ours to prune",
        )
        .expect("plain");
        fs::write(folder.join("holiday.jpg"), "someone else's").expect("other file");
        fs::write(
            folder.join("avchetan-phone-ab12-2026-11-30.db.age"),
            "another device's, not ours to prune",
        )
        .expect("phone copy");
        let name = "avchetan-pc-3f9a-2026-12-04.db.age";
        fs::write(backups.join(name), "new backup").expect("backup");

        copy_to_folder(&backups, &folder, name, 2, false).expect("copy");

        let mut left: Vec<String> = fs::read_dir(&folder)
            .expect("list")
            .map(|entry| {
                entry
                    .expect("entry")
                    .file_name()
                    .into_string()
                    .expect("name")
            })
            .collect();
        left.sort();
        assert_eq!(
            left,
            [
                "avchetan-2026-11-01.db",
                "avchetan-2026-12-03.db.age",
                "avchetan-pc-3f9a-2026-12-04.db.age",
                "avchetan-phone-ab12-2026-11-30.db.age",
                "holiday.jpg",
            ]
        );
        assert_eq!(
            fs::read_to_string(folder.join(name)).expect("copy"),
            "new backup"
        );

        // Already there: kept as it is unless "Back up now" replaces it.
        fs::write(backups.join(name), "newer backup").expect("backup");
        copy_to_folder(&backups, &folder, name, 2, false).expect("copy");
        assert_eq!(
            fs::read_to_string(folder.join(name)).expect("copy"),
            "new backup"
        );
        copy_to_folder(&backups, &folder, name, 2, true).expect("copy");
        assert_eq!(
            fs::read_to_string(folder.join(name)).expect("copy"),
            "newer backup"
        );

        // An unplugged drive: reported, and the folder is not made again.
        let gone = dir.join("unplugged");
        assert_eq!(
            copy_to_folder(&backups, &gone, name, 2, false),
            Err("backup_folder_missing")
        );
        assert!(!gone.exists());
        assert_eq!(
            copy_to_folder(&backups, Path::new("relative"), name, 2, false),
            Err("backup_folder_missing")
        );
        fs::remove_dir_all(&dir).expect("clean up");
    }

    #[test]
    fn accepts_only_plain_names() {
        assert!(is_plain_name("avchetan-export-2026-11-03-140311"));
        assert!(is_plain_name("raw_logs.csv"));
        assert!(!is_plain_name(".."));
        assert!(!is_plain_name("a/b.csv"));
        assert!(!is_plain_name("a\\b.csv"));
        assert!(!is_plain_name("c:"));
        assert!(!is_plain_name("CON"));
        assert!(!is_plain_name("nul.csv"));
        assert!(!is_plain_name("Com1.json"));
        assert!(!is_plain_name("LPT9"));
        assert!(!is_plain_name("trailing "));
        assert!(is_plain_name("console.csv"));
        assert!(is_plain_name("COM10.csv"));
    }

    #[test]
    fn exports_only_data_files() {
        assert!(is_export_file_name("avchetan-export.json"));
        assert!(is_export_file_name("raw_logs.csv"));
        assert!(is_export_file_name("README.md"));
        assert!(!is_export_file_name("run.bat"));
        assert!(!is_export_file_name("open.html"));
        assert!(!is_export_file_name("tasks.csv.lnk"));
        assert!(!is_export_file_name("aux.json"));
    }
}
