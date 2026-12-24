//! Speech model files: which are present, deleting one, and downloading one with its checksum.

use std::fs::{self, File};
use std::io::Write;
use std::path::Path;
use std::sync::atomic::Ordering;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, Runtime, State};

use super::{VoiceState, EVENT_DOWNLOAD, MODEL_HOSTS};
use crate::error::{CommandError, CommandResult};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelFile {
    file: String,
    present: bool,
    bytes: u64,
}

#[tauri::command]
pub fn voice_model_status(
    state: State<'_, VoiceState>,
    files: Vec<String>,
) -> CommandResult<Vec<ModelFile>> {
    files
        .into_iter()
        .map(|file| {
            let path = state.model_path(&file)?;
            let bytes = fs::metadata(&path).map(|m| m.len()).ok();
            Ok(ModelFile {
                file,
                present: bytes.is_some(),
                bytes: bytes.unwrap_or(0),
            })
        })
        .collect()
}

#[tauri::command]
pub fn voice_model_delete(state: State<'_, VoiceState>, file: String) -> CommandResult<()> {
    let path = state.model_path(&file)?;
    if let Ok(mut inner) = state.inner.lock() {
        if inner.model.as_ref().is_some_and(|m| m.path == path) {
            inner.model = None;
        }
    }
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(CommandError::new(
            "speech_model_delete_failed",
            format!("couldn't delete the model: {error}"),
        )),
    }
}

/// What the webview may ask for: a model by its ID. Where it comes from, its checksum and its
/// size are compiled in from the presets, so a bug or injected script in the webview can't make
/// the app fetch and keep a file of its choosing.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRequest {
    id: String,
}

/// One speech model from `packages/core/src/models/presets.json`, the only list of models.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SpeechModelPreset {
    id: String,
    file: String,
    url: String,
    sha256: String,
    size_bytes: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Presets {
    speech_models: Vec<SpeechModelPreset>,
}

const PRESETS_JSON: &str = include_str!("../../../../../packages/core/src/models/presets.json");

/// The compiled-in speech model with this ID.
fn speech_model(id: &str) -> Option<SpeechModelPreset> {
    let presets: Presets = serde_json::from_str(PRESETS_JSON).ok()?;
    presets
        .speech_models
        .into_iter()
        .find(|model| model.id == id)
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DownloadProgress {
    id: String,
    received: u64,
    total: u64,
}

#[tauri::command]
pub async fn voice_model_download<R: Runtime>(
    app: AppHandle<R>,
    request: DownloadRequest,
) -> CommandResult<()> {
    let state = app.state::<VoiceState>();
    let Some(request) = speech_model(&request.id) else {
        return Err(CommandError::new("invalid_input", "not a known model"));
    };
    let path = state.model_path(&request.file)?;
    let expected = request.sha256.to_ascii_lowercase();
    if !MODEL_HOSTS.iter().any(|host| request.url.starts_with(host))
        || expected.len() != 64
        || !expected.chars().all(|c| c.is_ascii_hexdigit())
    {
        return Err(CommandError::new(
            "invalid_input",
            "not a known model download",
        ));
    }
    if state.downloading.swap(true, Ordering::SeqCst) {
        return Err(CommandError::new(
            "speech_model_download_failed",
            "another model is downloading",
        ));
    }
    state.cancel_download.store(false, Ordering::SeqCst);
    let partial = path.with_extension("bin.part");
    let result = download(&app, &state, &request, &partial, &expected).await;
    state.downloading.store(false, Ordering::SeqCst);
    let saved = match result {
        Ok(()) => {
            let (from, to) = (partial.clone(), path);
            on_blocking(move || fs::rename(from, to)).await
        }
        Err(error) => Err(error),
    };
    if saved.is_err() {
        let leftover = partial.clone();
        let _ = on_blocking(move || fs::remove_file(leftover)).await;
    }
    saved
}

#[tauri::command]
pub fn voice_model_download_cancel(state: State<'_, VoiceState>) {
    state.cancel_download.store(true, Ordering::SeqCst);
}

fn failed(message: impl Into<String>) -> CommandError {
    CommandError::new("speech_model_download_failed", message)
}

/// File work for a download, on a thread meant for blocking: a disk write on the async
/// runtime's own threads holds up every other async command while it waits.
async fn on_blocking<T: Send + 'static>(
    work: impl FnOnce() -> std::io::Result<T> + Send + 'static,
) -> CommandResult<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| failed(format!("model file: {e}")))?
        .map_err(|e| failed(format!("model file: {e}")))
}

async fn download<R: Runtime>(
    app: &AppHandle<R>,
    state: &VoiceState,
    request: &SpeechModelPreset,
    partial: &Path,
    expected: &str,
) -> CommandResult<()> {
    let (folder, part) = (state.models_dir.clone(), partial.to_owned());
    let mut file = on_blocking(move || {
        fs::create_dir_all(folder)?;
        File::create(part)
    })
    .await?;
    let mut response = reqwest::get(&request.url)
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|e| failed(format!("download: {e}")))?;
    let total = response.content_length().unwrap_or(request.size_bytes);
    let mut hasher = Sha256::new();
    let mut received = 0u64;
    let mut last_emit = Instant::now();
    let progress = |received| DownloadProgress {
        id: request.id.clone(),
        received,
        total,
    };
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| failed(format!("download: {e}")))?
    {
        if state.cancel_download.load(Ordering::SeqCst) {
            return Err(CommandError::new("cancelled", "download cancelled"));
        }
        hasher.update(&chunk);
        let size = chunk.len() as u64;
        file = on_blocking(move || {
            let mut open = file;
            open.write_all(&chunk)?;
            Ok(open)
        })
        .await?;
        received += size;
        if received > request.size_bytes.saturating_mul(2) {
            return Err(failed("the download is larger than expected"));
        }
        if last_emit.elapsed() >= Duration::from_millis(250) {
            let _ = app.emit(EVENT_DOWNLOAD, progress(received));
            last_emit = Instant::now();
        }
    }
    on_blocking(move || {
        let mut open = file;
        open.flush()?;
        open.sync_all()
    })
    .await?;
    let actual = to_hex(&hasher.finalize());
    if actual != expected {
        return Err(failed("the downloaded model didn't match its checksum"));
    }
    let _ = app.emit(EVENT_DOWNLOAD, progress(received));
    Ok(())
}

fn to_hex(bytes: &[u8]) -> String {
    use std::fmt::Write as _;
    bytes.iter().fold(String::new(), |mut out, b| {
        let _ = write!(out, "{b:02x}");
        out
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::voice::valid_file_name;

    /// Every preset model can be found by its ID, from a Hugging Face address, with a real
    /// checksum and a file name the models folder accepts.
    #[test]
    fn compiled_in_speech_models_are_complete() {
        for id in ["whisper-base", "whisper-small-q5_1"] {
            let model = super::speech_model(id).expect(id);
            assert!(super::MODEL_HOSTS
                .iter()
                .any(|host| model.url.starts_with(host)));
            assert_eq!(model.sha256.len(), 64);
            assert!(model.sha256.chars().all(|c| c.is_ascii_hexdigit()));
            assert!(valid_file_name(&model.file));
            assert!(model.size_bytes > 0);
        }
        assert!(super::speech_model("anything-else").is_none());
    }

    #[test]
    fn hex_is_lowercase_and_padded() {
        assert_eq!(to_hex(&[0, 15, 255]), "000fff");
    }
}
