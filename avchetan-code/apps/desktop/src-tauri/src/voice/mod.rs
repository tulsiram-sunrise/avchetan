//! Voice capture (docs/product/voice-capture.md): records the microphone into memory and turns
//! it into text with whisper.cpp, offline. Audio is never written to disk, and the text is only
//! sent to the window that asked for it. Speech models are downloaded on request into
//! `models/whisper/` and checked against their SHA-256 before use. Which model, where it comes
//! from and its checksum come from the webview (presets.json); nothing here names a model.

mod events;
pub mod mic;
pub mod models;
mod transcribe;
mod unload;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Deserialize;
use tauri::{AppHandle, Emitter, Runtime, State, Window};
use whisper_rs::WhisperContext;

use crate::error::{CommandError, CommandResult};
use events::{emit_phase, emit_text, warn_on_emit, ErrorPayload, Phase};
use mic::open_stream;
use transcribe::{to_whisper_rate, transcribe};
use unload::Unloader;

const MODELS_FOLDER: &str = "models/whisper";
/// Whisper's input rate.
const WHISPER_RATE: u32 = 16_000;
/// A recording stops by itself after this long.
const MAX_RECORDING: Duration = Duration::from_secs(5 * 60);
/// A loaded model is dropped after this long unused, to give the memory back.
const UNLOAD_AFTER: Duration = Duration::from_secs(10 * 60);
/// How often the level meter is updated.
const LEVEL_EVERY: Duration = Duration::from_millis(60);
/// Less than this much audio is treated as nothing said.
const MIN_SAMPLES: usize = (WHISPER_RATE / 4) as usize;
/// Only these hosts are downloaded from (the URLs themselves live in presets.json).
const MODEL_HOSTS: [&str; 1] = ["https://huggingface.co/"];

pub const EVENT_STATE: &str = "voice:state";
pub const EVENT_LEVEL: &str = "voice:level";
pub const EVENT_TEXT: &str = "voice:text";
pub const EVENT_ERROR: &str = "voice:error";
pub const EVENT_DOWNLOAD: &str = "voice:download";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Finish {
    Transcribe,
    Cancel,
}

struct Recording {
    finish: Sender<Finish>,
}

struct LoadedModel {
    path: PathBuf,
    context: Arc<WhisperContext>,
}

#[derive(Default)]
struct Inner {
    recording: Option<Recording>,
    model: Option<LoadedModel>,
}

pub struct VoiceState {
    models_dir: PathBuf,
    inner: Arc<Mutex<Inner>>,
    /// Bumped on every use of the model; the unload timer only drops a model nobody touched.
    used: Arc<AtomicU64>,
    unloader: Unloader,
    downloading: AtomicBool,
    cancel_download: Arc<AtomicBool>,
}

impl VoiceState {
    pub fn new(data_dir: &Path) -> Self {
        whisper_rs::install_logging_hooks();
        Self {
            models_dir: data_dir.join(MODELS_FOLDER),
            inner: Arc::default(),
            used: Arc::default(),
            unloader: Unloader::default(),
            downloading: AtomicBool::new(false),
            cancel_download: Arc::default(),
        }
    }

    fn model_path(&self, file: &str) -> CommandResult<PathBuf> {
        if !valid_file_name(file) {
            return Err(CommandError::new("invalid_input", "not a model file name"));
        }
        Ok(self.models_dir.join(file))
    }
}

/// Model files are plain names such as `ggml-base.bin`: no folders, so nothing outside
/// `models/whisper/` can be read, written or deleted.
fn valid_file_name(file: &str) -> bool {
    !file.is_empty()
        && file.len() <= 100
        && file.ends_with(".bin")
        && !file.starts_with('.')
        && file
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartRequest {
    /// The model file in `models/whisper/`; ignored for a microphone test.
    file: String,
    /// `auto`, or a Whisper language code such as `en` or `hi`.
    language: String,
    /// A microphone name, or empty for the default.
    device: String,
    /// A microphone test: shows the level, never transcribes.
    #[serde(default)]
    test: bool,
}

/// Starts recording. Errors about the microphone or a missing model come back here; what
/// happens after (text, or a transcription error) comes as events to the calling window.
/// `async`, like stop and cancel: opening a microphone takes a moment, and a command without it
/// runs on the main thread, where the windows would wait for it.
#[tauri::command(async)]
pub fn voice_start<R: Runtime>(
    app: AppHandle<R>,
    window: Window<R>,
    state: State<'_, VoiceState>,
    request: StartRequest,
) -> CommandResult<()> {
    let language = match request.language.as_str() {
        "auto" => None,
        code if code.len() <= 3 && code.chars().all(|c| c.is_ascii_lowercase()) => {
            Some(code.to_owned())
        }
        _ => return Err(CommandError::new("invalid_input", "unknown language")),
    };
    let model_path = if request.test {
        None
    } else {
        if !cpu_supported() {
            return Err(CommandError::new(
                "speech_unsupported_cpu",
                "this PC's processor is too old for the speech model",
            ));
        }
        let path = state.model_path(&request.file)?;
        if !path.is_file() {
            return Err(CommandError::new(
                "speech_model_missing",
                "the speech model isn't downloaded",
            ));
        }
        Some(path)
    };

    let mut inner = state.inner.lock().map_err(|_| busy())?;
    if inner.recording.is_some() {
        return Ok(());
    }
    let (finish_tx, finish_rx) = mpsc::channel::<Finish>();
    let (ready_tx, ready_rx) = mpsc::channel::<CommandResult<()>>();
    let label = window.label().to_owned();
    let shared = Arc::clone(&state.inner);
    let used = Arc::clone(&state.used);
    let unload = state.unloader.sender(&state.inner, &state.used);
    let device = request.device;

    thread::spawn(move || {
        let samples = Arc::new(Mutex::new(Vec::<f32>::new()));
        let (stream, rate) = match open_stream(&app, &label, &device, Arc::clone(&samples)) {
            Ok(opened) => opened,
            Err(error) => {
                let _ = ready_tx.send(Err(error));
                return;
            }
        };
        let _ = ready_tx.send(Ok(()));
        emit_phase(&app, &label, Phase::Listening);

        let finish = match finish_rx.recv_timeout(MAX_RECORDING) {
            Ok(finish) => finish,
            Err(RecvTimeoutError::Timeout) => Finish::Transcribe,
            Err(RecvTimeoutError::Disconnected) => Finish::Cancel,
        };
        drop(stream);
        if let Ok(mut inner) = shared.lock() {
            inner.recording = None;
        }
        let recorded = samples.lock().map(|mut s| std::mem::take(&mut *s));
        let Some(model_path) = model_path.filter(|_| finish == Finish::Transcribe) else {
            emit_phase(&app, &label, Phase::Idle);
            return;
        };
        let audio = to_whisper_rate(&recorded.unwrap_or_default(), rate);
        if audio.len() < MIN_SAMPLES {
            emit_text(&app, &label, String::new(), 0.0, 0);
            emit_phase(&app, &label, Phase::Idle);
            return;
        }
        emit_phase(&app, &label, Phase::Transcribing);
        let started = Instant::now();
        match transcribe(&shared, &used, &model_path, language.as_deref(), &audio) {
            Ok(text) => emit_text(
                &app,
                &label,
                text,
                audio.len() as f32 / WHISPER_RATE as f32,
                u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
            ),
            Err(code) => {
                warn_on_emit(app.emit_to(&label, EVENT_ERROR, ErrorPayload { code }));
            }
        }
        emit_phase(&app, &label, Phase::Idle);
        if let Some(unload) = &unload {
            // Gone only if its thread ended, which leaves the model loaded: memory, not harm.
            let _ = unload.send(());
        }
    });

    match ready_rx.recv() {
        Ok(Ok(())) => {
            inner.recording = Some(Recording { finish: finish_tx });
            Ok(())
        }
        Ok(Err(error)) => Err(error),
        Err(_) => Err(CommandError::new("mic_unavailable", "the recorder stopped")),
    }
}

/// Stops recording and turns it into text.
#[tauri::command(async)]
pub fn voice_stop(state: State<'_, VoiceState>) -> CommandResult<()> {
    finish(&state, Finish::Transcribe)
}

/// Stops recording and throws the audio away.
#[tauri::command(async)]
pub fn voice_cancel(state: State<'_, VoiceState>) -> CommandResult<()> {
    finish(&state, Finish::Cancel)
}

fn finish(state: &VoiceState, how: Finish) -> CommandResult<()> {
    let inner = state.inner.lock().map_err(|_| busy())?;
    if let Some(recording) = &inner.recording {
        // The thread may have stopped on its own (time limit) a moment ago; that's fine.
        let _ = recording.finish.send(how);
    }
    Ok(())
}

/// whisper.cpp is built for AVX2 and FMA (.cargo/config.toml); without them it would crash.
fn cpu_supported() -> bool {
    #[cfg(target_arch = "x86_64")]
    {
        std::arch::is_x86_feature_detected!("avx2")
            && std::arch::is_x86_feature_detected!("fma")
            && std::arch::is_x86_feature_detected!("f16c")
    }
    #[cfg(not(target_arch = "x86_64"))]
    {
        true
    }
}

fn busy() -> CommandError {
    CommandError::new("voice_unavailable", "voice is unavailable")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn model_file_names_stay_in_the_folder() {
        assert!(valid_file_name("ggml-base.bin"));
        assert!(valid_file_name("ggml-small-q5_1.bin"));
        assert!(!valid_file_name("../avchetan.db"));
        assert!(!valid_file_name("..\\x.bin"));
        assert!(!valid_file_name("a/b.bin"));
        assert!(!valid_file_name("C:x.bin"));
        assert!(!valid_file_name(".bin"));
        assert!(!valid_file_name("model.exe"));
        assert!(!valid_file_name(""));
    }
}
