//! What a dictation tells the window that asked for it.

use serde::Serialize;
use tauri::{AppHandle, Emitter, Runtime};

use super::{EVENT_STATE, EVENT_TEXT};

#[derive(Debug, Serialize, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub(super) enum Phase {
    Listening,
    Transcribing,
    Idle,
}

#[derive(Serialize, Clone)]
struct StatePayload {
    phase: Phase,
}

#[derive(Serialize, Clone)]
pub(super) struct ErrorPayload {
    pub(super) code: &'static str,
}

#[derive(Serialize, Clone)]
struct TextPayload {
    text: String,
    /// Seconds of audio, for the log line on the TS side.
    seconds: f32,
    millis: u64,
}

pub(super) fn emit_phase<R: Runtime>(app: &AppHandle<R>, label: &str, phase: Phase) {
    warn_on_emit(app.emit_to(label, EVENT_STATE, StatePayload { phase }));
}

pub(super) fn emit_text<R: Runtime>(
    app: &AppHandle<R>,
    label: &str,
    text: String,
    seconds: f32,
    millis: u64,
) {
    warn_on_emit(app.emit_to(
        label,
        EVENT_TEXT,
        TextPayload {
            text,
            seconds,
            millis,
        },
    ));
}

pub(super) fn warn_on_emit(result: tauri::Result<()>) {
    crate::error::warn_on_err("voice event", result);
}
