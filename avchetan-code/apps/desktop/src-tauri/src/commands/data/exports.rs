//! Exports (JSON, CSV, a zip) into the exports folder, and opening the app's folders.

use std::fs;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

use super::names::{is_export_file_name, is_plain_name};
use super::{backups_dir, io_failed, EXPORTS_FOLDER};
use crate::backup_crypto;
use crate::commands::db::DbState;
use crate::error::{CommandError, CommandResult};
use crate::export_zip;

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
