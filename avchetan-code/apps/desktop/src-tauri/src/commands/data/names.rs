//! Which file names the backup and export commands accept: dated backups, plain export names.

use super::{BACKUP_PREFIX, BACKUP_SUFFIX, PLAIN_BACKUP_SUFFIX};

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
pub(super) fn is_tag(tag: &str) -> bool {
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
pub(super) fn is_encrypted_backup_name(name: &str) -> bool {
    parse_backup_name(name).is_some_and(|parsed| parsed.encrypted && parsed.tag.is_some())
}

/// Any backup: a new one, or a date-only one from before (plain before v0.6.0).
pub(super) fn is_backup_name(name: &str) -> bool {
    parse_backup_name(name).is_some()
}

/// The backups to delete once `name` is made, keeping the newest `keep`: only this device's own
/// and untagged ones from before, dated up to `name`'s day, so a file from a clock that ran ahead
/// is never taken for the newest. With `encrypted_only` (the chosen folder), plain `.db` files
/// are never touched. Same rule as packages/db `backupsToPrune` (Day 16 security review).
pub(super) fn backups_to_prune(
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
pub(super) fn is_plain_name(name: &str) -> bool {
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
pub(super) fn is_export_file_name(name: &str) -> bool {
    is_plain_name(name)
        && [".json", ".csv", ".md"]
            .iter()
            .any(|extension| name.to_ascii_lowercase().ends_with(extension))
}

#[cfg(test)]
mod tests {
    use super::*;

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
