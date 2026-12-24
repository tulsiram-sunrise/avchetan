//! The screen-time settings the dock sends: on or off, the recording hours, the pause, idle.

use serde::Deserialize;

use super::{MAX_APP_LEN, MAX_WATCH_APPS, MAX_WINDOWS};
use crate::error::{CommandError, CommandResult};

/// A UTC time range to record in, from the schedule in Settings → Screen time.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecordingWindow {
    pub start_ms: i64,
    pub end_ms: i64,
}

/// What the dock sends whenever a screen-time setting changes, at start, and each midnight.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScreenConfig {
    pub enabled: bool,
    /// `None` records always; otherwise only inside these ranges (the dock sends the next days'
    /// worth, worked out in the app's time zone).
    pub recording_windows: Option<Vec<RecordingWindow>>,
    pub paused_until_ms: Option<i64>,
    pub idle_cutoff_sec: u32,
    /// Apps that count while you watch, by file name (case ignored).
    pub watch_apps: Vec<String>,
}

impl ScreenConfig {
    pub(super) fn off() -> Self {
        Self {
            enabled: false,
            recording_windows: None,
            paused_until_ms: None,
            idle_cutoff_sec: 180,
            watch_apps: Vec::new(),
        }
    }

    pub(super) fn check(&self) -> CommandResult<()> {
        let bad = |message: &str| Err(CommandError::new("invalid_screen_time", message));
        if !(60..=3_600).contains(&self.idle_cutoff_sec) {
            return bad("Idle cutoff out of range");
        }
        if let Some(windows) = &self.recording_windows {
            if windows.len() > MAX_WINDOWS || windows.iter().any(|w| w.start_ms >= w.end_ms) {
                return bad("Bad recording hours");
            }
        }
        if self.watch_apps.len() > MAX_WATCH_APPS
            || self
                .watch_apps
                .iter()
                .any(|app| app.is_empty() || app.len() > MAX_APP_LEN)
        {
            return bad("Bad watch list");
        }
        Ok(())
    }

    pub(super) fn watches(&self, app: &str) -> bool {
        self.watch_apps
            .iter()
            .any(|watched| watched.eq_ignore_ascii_case(app))
    }

    pub(super) fn paused(&self, now: i64) -> bool {
        self.paused_until_ms.is_some_and(|until| now < until)
    }

    /// When recording at `now` must stop because the hours end: `Some(end)` inside a range,
    /// `Some(i64::MAX)` with no schedule, `None` outside the hours.
    pub(super) fn hours_end(&self, now: i64) -> Option<i64> {
        match &self.recording_windows {
            None => Some(i64::MAX),
            Some(windows) => windows
                .iter()
                .find(|w| w.start_ms <= now && now < w.end_ms)
                .map(|w| w.end_ms),
        }
    }
}
