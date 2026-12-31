//! Secrets in the OS keychain (Windows Credential Manager). Values never reach logs,
//! error messages or disk in plaintext (CLAUDE.md rule 7).

use std::sync::OnceLock;

use crate::error::{CommandError, CommandResult};

/// The app's identifier, so a copy run under another identifier (the screenshot demo,
/// tooling/scripts/screenshots) never reads this app's keys and tokens.
static SERVICE: OnceLock<String> = OnceLock::new();
const DEFAULT_SERVICE: &str = "app.avchetan";

/// Called once at startup with the app's identifier.
pub fn use_service(identifier: &str) {
    let _ = SERVICE.set(identifier.to_string());
}

fn service() -> &'static str {
    SERVICE.get().map_or(DEFAULT_SERVICE, String::as_str)
}

fn store_failed(error: keyring::Error) -> CommandError {
    // keyring errors describe the platform failure, never the secret value.
    CommandError::new("secret_store_failed", error.to_string())
}

/// Names follow `area:scope:name` (packages/shared/src/adapters.ts).
fn entry(name: &str) -> CommandResult<keyring::Entry> {
    if name.is_empty() || name.len() > 200 || !name.contains(':') {
        return Err(CommandError::new(
            "secret_invalid_name",
            "Invalid secret name",
        ));
    }
    keyring::Entry::new(service(), name).map_err(store_failed)
}

/// Secrets only Rust reads, to hand straight to a child process: the webview can't read,
/// replace or delete them, so script running in it never sees the hub's private key or the keys
/// of the two databases.
const RUST_ONLY: [&str; 3] = [
    crate::commands::hub::KEY_SECRET,
    crate::commands::hub::DATA_KEY_SECRET,
    crate::db_crypt::KEY_SECRET,
];

fn for_webview(name: &str) -> CommandResult<&str> {
    if RUST_ONLY.contains(&name) {
        return Err(CommandError::new(
            "secret_invalid_name",
            "Invalid secret name",
        ));
    }
    Ok(name)
}

/// For Rust code that hands a secret straight to a child process, never back to a webview.
pub fn read(name: &str) -> CommandResult<Option<String>> {
    match entry(name)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(store_failed(error)),
    }
}

/// For Rust code that makes a secret itself.
pub fn write(name: &str, value: &str) -> CommandResult<()> {
    entry(name)?.set_password(value).map_err(store_failed)
}

#[tauri::command(async)]
pub fn secret_get(name: String) -> CommandResult<Option<String>> {
    read(for_webview(&name)?)
}

#[tauri::command(async)]
pub fn secret_set(name: String, value: String) -> CommandResult<()> {
    write(for_webview(&name)?, &value)
}

#[tauri::command(async)]
pub fn secret_delete(name: String) -> CommandResult<()> {
    match entry(for_webview(&name)?)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(store_failed(error)),
    }
}
