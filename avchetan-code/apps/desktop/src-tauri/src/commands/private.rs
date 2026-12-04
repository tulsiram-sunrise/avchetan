//! Copying and saving the recovery key (ADR-0036), and pairing codes that carry it.

use std::fs;

use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use crate::error::{CommandError, CommandResult};

/// More than any pairing code or recovery key file; a copy is never a whole document.
const MAX_PRIVATE_BYTES: usize = 4096;
const KEY_FILE_NAME: &str = "Avchetan recovery key.txt";
/// An age identity file starts its key line with this (packages/sync recovery-key.ts).
const KEY_MARK: &str = "AGE-SECRET-KEY-PQ-1";

/// Copies `text` kept out of Windows' clipboard history and cloud clipboard.
#[tauri::command(async)]
pub fn clipboard_write_private(text: String) -> CommandResult<()> {
    if text.is_empty() || text.len() > MAX_PRIVATE_BYTES {
        return Err(CommandError::new("copy_failed", "Nothing to copy"));
    }
    if crate::clipboard::write_private_text(&text) {
        Ok(())
    } else {
        Err(CommandError::new("copy_failed", "Couldn't copy"))
    }
}

fn is_key_file(text: &str) -> bool {
    text.len() <= MAX_PRIVATE_BYTES && text.lines().any(|line| line.starts_with(KEY_MARK))
}

/// Asks where to save the recovery key file and writes it there. `None` when the person
/// cancelled. Only a recovery key file is written, so this can't save anything else.
#[tauri::command(async)]
pub fn recovery_key_save(
    app: AppHandle,
    window: WebviewWindow,
    text: String,
) -> CommandResult<Option<String>> {
    if !is_key_file(&text) {
        return Err(CommandError::new("save_failed", "Not a recovery key file"));
    }
    let Some(chosen) = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_file_name(KEY_FILE_NAME)
        .add_filter("Text", &["txt"])
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let path = chosen
        .into_path()
        .map_err(|error| CommandError::new("save_failed", error.to_string()))?;
    fs::write(&path, text).map_err(|error| CommandError::new("save_failed", error.to_string()))?;
    Ok(Some(path.display().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_only_a_recovery_key_file() {
        assert!(is_key_file(
            "# Avchetan recovery key\nAGE-SECRET-KEY-PQ-1ABC\n"
        ));
        assert!(!is_key_file("anything else"));
        assert!(!is_key_file(&format!("{KEY_MARK}{}", "A".repeat(5000))));
    }
}
