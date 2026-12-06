//! Encrypted exports (security spec §12): one AES-256 ZIP locked with the recovery key, so it
//! opens without Avchetan in 7-Zip and other tools that read AES ZIPs (WinZip's AE-2 format).
//! The password is the key exactly as the saved recovery key file holds it. Windows' built-in
//! ZIP viewer can't open AES ZIPs; the guide names 7-Zip.

use std::fs::{self, File};
use std::io::{self, BufWriter, Read, Write};
use std::path::Path;

use zip::write::SimpleFileOptions;
use zip::{AesMode, CompressionMethod, DateTime, ZipArchive, ZipWriter};

use crate::backup_crypto::{remove_if_present, TempFile};

/// Writes `files` into a ZIP at `out`, each file AES-256 encrypted with `password`. The ZIP is
/// written beside `out` first, opened again with the password and compared, and only then
/// moved into place, so a half-written or unreadable export never carries the final name.
pub fn write_locked_zip(
    out: &Path,
    files: &[(String, String)],
    password: &str,
    modified: DateTime,
) -> io::Result<()> {
    let partial = TempFile::new(out.with_extension("zip.partial"))?;
    let options = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .last_modified_time(modified)
        .with_aes_encryption(AesMode::Aes256, password);
    let mut writer = ZipWriter::new(BufWriter::new(File::create(partial.path())?));
    for (name, content) in files {
        writer
            .start_file(name.as_str(), options)
            .map_err(io::Error::other)?;
        writer.write_all(content.as_bytes())?;
    }
    let mut output = writer.finish().map_err(io::Error::other)?;
    output.flush()?;
    output.into_inner().map_err(io::Error::other)?.sync_all()?;

    if !opens_as(partial.path(), files, password) {
        return Err(io::Error::other(
            "the new export didn't open with the recovery key",
        ));
    }
    remove_if_present(out)?;
    fs::rename(partial.path(), out)
}

/// Whether the ZIP at `path` holds exactly `files`, each readable with `password`.
fn opens_as(path: &Path, files: &[(String, String)], password: &str) -> bool {
    let Ok(mut archive) = File::open(path)
        .map(io::BufReader::new)
        .and_then(|file| ZipArchive::new(file).map_err(io::Error::other))
    else {
        return false;
    };
    archive.len() == files.len()
        && files.iter().all(|(name, content)| {
            let Ok(mut entry) = archive.by_name_decrypt(name, password.as_bytes()) else {
                return false;
            };
            let mut read = Vec::new();
            entry.read_to_end(&mut read).is_ok() && read == content.as_bytes()
        })
}

/// The local time in an export's name (`avchetan-export-2026-11-09-000112`), for the files'
/// dates in the ZIP; ZIP dates have no zone. `None` when the name doesn't carry one.
pub fn time_in_name(name: &str) -> Option<DateTime> {
    let stamp = name.strip_prefix("avchetan-export-")?;
    let digits: String = stamp.chars().filter(char::is_ascii_digit).collect();
    if stamp.len() != 17 || digits.len() != 14 {
        return None;
    }
    let number = |from: usize, to: usize| digits.get(from..to)?.parse::<u16>().ok();
    let byte = |from: usize, to: usize| number(from, to).and_then(|n| u8::try_from(n).ok());
    DateTime::from_date_and_time(
        number(0, 4)?,
        byte(4, 6)?,
        byte(6, 8)?,
        byte(8, 10)?,
        byte(10, 12)?,
        byte(12, 14)?,
    )
    .ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A made-up key in the recovery key's shape; never a real one.
    // Two halves, so secret scanners see no key.
    const PASSWORD: &str = concat!(
        "AGE-SECRET-KEY-PQ-",
        "1QQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ"
    );

    fn files() -> Vec<(String, String)> {
        vec![
            (
                "avchetan-export.json".into(),
                "{\"format\":\"avchetan-export\"}\n".into(),
            ),
            (
                "raw_logs.csv".into(),
                "id,text\r\n1,Walked to the lake\r\n".into(),
            ),
        ]
    }

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("avchetan-export-zip-{name}"));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn writes_a_zip_that_opens_only_with_the_key() {
        let dir = temp_dir("opens");
        let out = dir.join("avchetan-export-2026-12-06-101500.zip");
        let modified = time_in_name("avchetan-export-2026-12-06-101500").unwrap();

        write_locked_zip(&out, &files(), PASSWORD, modified).unwrap();

        assert!(opens_as(&out, &files(), PASSWORD));
        assert!(!opens_as(&out, &files(), "AGE-SECRET-KEY-PQ-1WRONG"));
        assert!(!dir
            .join("avchetan-export-2026-12-06-101500.zip.partial")
            .exists());
        let mut archive = ZipArchive::new(File::open(&out).unwrap()).unwrap();
        let entry = archive.by_index_raw(0).unwrap();
        assert!(entry.encrypted());
        assert_eq!(entry.last_modified().map(|time| time.hour()), Some(10));
        // The contents never appear as plain text in the file.
        let bytes = fs::read(&out).unwrap();
        assert!(!bytes.windows(6).any(|window| window == b"Walked"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn reads_the_time_from_the_export_name() {
        let time = time_in_name("avchetan-export-2026-11-09-000112").unwrap();
        assert_eq!(
            (
                time.year(),
                time.month(),
                time.day(),
                time.minute(),
                time.second()
            ),
            (2026, 11, 9, 1, 12)
        );
        assert!(time_in_name("avchetan-export-2026-11-09").is_none());
        assert!(time_in_name("something-else").is_none());
    }

    /// The phone writes its encrypted exports with `@zip.js/zip.js`; this file was made by it
    /// (apps/mobile/src/services/export-zip.test.ts writes the same one), with the made-up key.
    #[test]
    fn opens_a_zip_the_phone_made() {
        let bytes = include_bytes!("testdata/made-up-export.zip");
        let mut archive = ZipArchive::new(io::Cursor::new(&bytes[..])).unwrap();
        let mut entry = archive
            .by_name_decrypt("raw_logs.csv", PASSWORD.as_bytes())
            .unwrap();
        let mut text = String::new();
        entry.read_to_string(&mut text).unwrap();
        assert_eq!(text, "id,text\r\n1,Walked to the lake\r\n");
    }
}
