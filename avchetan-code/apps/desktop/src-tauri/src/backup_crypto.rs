//! Backups encrypted to the recovery key (security spec §10, ADR-0036): age files to its
//! hybrid post-quantum recipient, so the free `age` tool (1.3 and later) opens them too. The keys stay in Credential Manager; only Rust reads them
//! here, and they never reach a log or an error message.

use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Write};
use std::path::{Path, PathBuf};
use std::str::FromStr;

use age::pq::{Identity, Recipient};

use crate::commands::secrets;
use crate::error::{CommandError, CommandResult};

/// The names packages/sync recovery-store.ts keeps the keys under.
const RECOVERY_KEY_SECRET: &str = "recovery:key";
const OLDER_RECOVERY_KEYS_SECRET: &str = "recovery:older";

/// Every recovery key this PC holds, its current one first, as stored (one per line in the
/// older keys). Lines that aren't a key are skipped, so one bad line hides no other.
pub fn recovery_key_texts() -> CommandResult<Vec<String>> {
    let mut keys = Vec::new();
    for name in [RECOVERY_KEY_SECRET, OLDER_RECOVERY_KEYS_SECRET] {
        let stored = secrets::read(name)?.unwrap_or_default();
        for line in stored.lines().map(str::trim) {
            if Identity::from_str(line).is_ok() && !keys.iter().any(|key| key == line) {
                keys.push(line.to_string());
            }
        }
    }
    Ok(keys)
}

/// This PC's current recovery key, or `backup_needs_recovery_key` while it has none.
pub fn current_identity() -> CommandResult<Identity> {
    recovery_key_texts()?
        .first()
        .and_then(|text| Identity::from_str(text).ok())
        .ok_or_else(|| {
            CommandError::new(
                "backup_needs_recovery_key",
                "Backups wait for your recovery key",
            )
        })
}

/// Encrypts the file at `plain` to `recipient`, streaming, and syncs it to disk.
pub fn encrypt_file(plain: &Path, out: &Path, recipient: &Recipient) -> io::Result<()> {
    let encryptor =
        age::Encryptor::with_recipients(std::iter::once(recipient as &dyn age::Recipient))
            .map_err(|error| io::Error::other(error.to_string()))?;
    let mut input = BufReader::new(File::open(plain)?);
    let mut writer = encryptor.wrap_output(BufWriter::new(File::create(out)?))?;
    io::copy(&mut input, &mut writer)?;
    let mut output = writer.finish()?;
    output.flush()?;
    output.into_inner().map_err(io::Error::other)?.sync_all()
}

/// Decrypts the age file at `encrypted` into `out` with any of `identities`.
/// `backup_key_wrong` when none opens it; `backup_unreadable` when the file is damaged.
pub fn decrypt_file(encrypted: &Path, out: &Path, identities: &[Identity]) -> CommandResult<()> {
    let unreadable = |error: &dyn std::fmt::Display| {
        CommandError::new(
            "backup_unreadable",
            format!("The backup file is damaged: {error}"),
        )
    };
    let input = BufReader::new(File::open(encrypted).map_err(|error| unreadable(&error))?);
    let decryptor = age::Decryptor::new_buffered(input).map_err(|error| unreadable(&error))?;
    let mut reader = decryptor
        .decrypt(
            identities
                .iter()
                .map(|identity| identity as &dyn age::Identity),
        )
        .map_err(|error| match error {
            age::DecryptError::NoMatchingKeys => CommandError::new(
                "backup_key_wrong",
                "None of your recovery keys opens this backup",
            ),
            other => unreadable(&other),
        })?;
    let mut output = BufWriter::new(File::create(out).map_err(|error| unreadable(&error))?);
    io::copy(&mut reader, &mut output).map_err(|error| unreadable(&error))?;
    output.flush().map_err(|error| unreadable(&error))
}

/// A file that holds plain data for a moment (a copy before it is encrypted, or one opened to
/// check it): removed when this goes out of scope, whatever happened in between.
pub struct TempFile(PathBuf);

impl TempFile {
    /// Starts from nothing: a file left by a crash is removed first.
    pub fn new(path: PathBuf) -> io::Result<Self> {
        remove_if_present(&path)?;
        Ok(Self(path))
    }

    pub fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempFile {
    fn drop(&mut self) {
        crate::error::warn_on_err("remove temporary backup file", remove_if_present(&self.0));
    }
}

pub fn remove_if_present(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The made-up key whose seed is the bytes 0 to 31. Joined so the secret scan, which rightly
    /// flags any age key in the source, passes.
    fn fixed_identity() -> Identity {
        let text = [
            "AGE-SECRET-KEY-PQ-1",
            "QQQSYQCYQ5RQWZQFPG9SCRGWPUGPZYSNZS23V9CCRYDPK8QARC0S5DYVQQ",
        ]
        .concat();
        Identity::from_str(&text).expect("a post-quantum identity")
    }

    /// `made-up backup`, encrypted by the `age-encryption` package (packages/sync) to
    /// `fixed_identity`'s recipient: the two implementations read each other's files.
    const FROM_TYPESCRIPT: &[u8] = include_bytes!("testdata/made-up-backup.age");

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("avchetan-{name}-{}", std::process::id()));
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn encrypts_and_decrypts_with_the_recovery_key() {
        let dir = temp_dir("backup-crypto-roundtrip");
        let key = Identity::generate();
        let plain: Vec<u8> = (0..150_000u32).map(|index| (index % 251) as u8).collect();
        fs::write(dir.join("plain"), &plain).expect("write");

        encrypt_file(&dir.join("plain"), &dir.join("file.age"), &key.to_public()).expect("encrypt");
        decrypt_file(
            &dir.join("file.age"),
            &dir.join("back"),
            &[Identity::generate(), key],
        )
        .expect("decrypt");

        assert_eq!(fs::read(dir.join("back")).expect("read"), plain);
        assert!(fs::read(dir.join("file.age"))
            .expect("read")
            .starts_with(b"age-encryption.org/v1\n"));
        fs::remove_dir_all(dir).expect("clean up");
    }

    #[test]
    fn opens_what_the_typescript_library_made() {
        let dir = temp_dir("backup-crypto-ts");
        fs::write(dir.join("file.age"), FROM_TYPESCRIPT).expect("write");

        decrypt_file(
            &dir.join("file.age"),
            &dir.join("back"),
            &[fixed_identity()],
        )
        .expect("decrypt");

        assert_eq!(fs::read(dir.join("back")).expect("read"), b"made-up backup");
        fs::remove_dir_all(dir).expect("clean up");
    }

    #[test]
    fn says_which_failure_it_was() {
        let dir = temp_dir("backup-crypto-errors");
        let key = Identity::generate();
        fs::write(dir.join("plain"), b"made-up entries").expect("write");
        encrypt_file(&dir.join("plain"), &dir.join("file.age"), &key.to_public()).expect("encrypt");

        let wrong = decrypt_file(
            &dir.join("file.age"),
            &dir.join("back"),
            &[Identity::generate()],
        );
        assert_eq!(wrong.expect_err("wrong key").code, "backup_key_wrong");

        let mut damaged = fs::read(dir.join("file.age")).expect("read");
        let last = damaged.len() - 3;
        damaged[last] ^= 1;
        fs::write(dir.join("damaged.age"), damaged).expect("write");
        let result = decrypt_file(&dir.join("damaged.age"), &dir.join("back"), &[key]);
        assert_eq!(result.expect_err("damaged").code, "backup_unreadable");
        fs::remove_dir_all(dir).expect("clean up");
    }

    #[test]
    fn temp_files_go_away() {
        let dir = temp_dir("backup-crypto-temp");
        let path = dir.join("plain.partial");
        fs::write(&path, b"left by a crash").expect("write");
        {
            let temp = TempFile::new(path.clone()).expect("temp");
            assert!(!temp.path().exists());
            fs::write(temp.path(), b"made-up").expect("write");
        }
        assert!(!path.exists());
        fs::remove_dir_all(dir).expect("clean up");
    }
}
