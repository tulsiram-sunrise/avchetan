//! Screen time's collector (docs/product/screen-time.md §2, ADR-0038). Rust only collects: which
//! app was in front, from when to when, held in memory. TypeScript takes the finished sessions,
//! filters them, matches rules, adds them up into hours and acknowledges them; titles never reach
//! the disk. The recording hours and the pause are checked here, so nothing outside them is held.
//!
//! `Collector` is the whole logic, with times passed in (tested below); the rest feeds it from
//! Windows' events and a 5-second tick.

use std::collections::VecDeque;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Runtime};

use crate::context::{screen_foreground, WindowContext};
use crate::error::{CommandError, CommandResult};
use crate::session::{subscribe, SessionEvent};

/// How often idle and the window's title are checked.
const TICK_MS: u64 = 5_000;
/// Sessions held while the webview doesn't take them (about two weeks of a busy PC); the oldest
/// go first.
const MAX_HELD: usize = 20_000;
const MAX_WINDOWS: usize = 64;
const MAX_WATCH_APPS: usize = 200;
const MAX_APP_LEN: usize = 260;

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
    fn off() -> Self {
        Self {
            enabled: false,
            recording_windows: None,
            paused_until_ms: None,
            idle_cutoff_sec: 180,
            watch_apps: Vec::new(),
        }
    }

    fn check(&self) -> CommandResult<()> {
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

    fn watches(&self, app: &str) -> bool {
        self.watch_apps
            .iter()
            .any(|watched| watched.eq_ignore_ascii_case(app))
    }

    fn paused(&self, now: i64) -> bool {
        self.paused_until_ms.is_some_and(|until| now < until)
    }

    /// When recording at `now` must stop because the hours end: `Some(end)` inside a range,
    /// `Some(i64::MAX)` with no schedule, `None` outside the hours.
    fn hours_end(&self, now: i64) -> Option<i64> {
        match &self.recording_windows {
            None => Some(i64::MAX),
            Some(windows) => windows
                .iter()
                .find(|w| w.start_ms <= now && now < w.end_ms)
                .map(|w| w.end_ms),
        }
    }
}

/// Time with one window in front. `continues` marks the same app going on (its title changed,
/// or a save cut it), so it isn't counted as another visit.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenSession {
    pub seq: u64,
    pub started_at_ms: i64,
    pub ended_at_ms: i64,
    pub app: String,
    pub app_name: String,
    /// For rules only; TypeScript drops it after matching.
    pub title: String,
    /// Counted without input (an app that counts while you watch).
    pub watching: bool,
    pub continues: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TakenSessions {
    pub sessions: Vec<ScreenSession>,
    /// Pass back to `screen_ack_sessions` once they are written.
    pub up_to: u64,
    /// Sessions dropped because nothing took them in time.
    pub dropped: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenStatus {
    pub counting: bool,
    pub held: usize,
}

#[derive(Clone, Debug)]
struct Current {
    started_at_ms: i64,
    front: WindowContext,
    watching: bool,
    continues: bool,
}

pub struct Collector {
    config: ScreenConfig,
    /// The window in front now, counted or not, so counting can start again on return.
    front: Option<WindowContext>,
    current: Option<Current>,
    finished: VecDeque<ScreenSession>,
    next_seq: u64,
    locked: bool,
    asleep: bool,
    /// The last input before going idle, while idle.
    idle_since: Option<i64>,
    dropped: u64,
}

fn same_app(a: &WindowContext, b: &WindowContext) -> bool {
    a.app.eq_ignore_ascii_case(&b.app)
}

impl Collector {
    pub fn new() -> Self {
        Self {
            config: ScreenConfig::off(),
            front: None,
            current: None,
            finished: VecDeque::new(),
            next_seq: 1,
            locked: false,
            asleep: false,
            idle_since: None,
            dropped: 0,
        }
    }

    pub fn enabled(&self) -> bool {
        self.config.enabled
    }

    fn may_count(&self, now: i64) -> bool {
        self.config.enabled
            && !self.locked
            && !self.asleep
            && self.idle_since.is_none()
            && !self.config.paused(now)
            && self.config.hours_end(now).is_some()
    }

    pub fn counting(&self) -> bool {
        self.current.is_some()
    }

    fn end_current(&mut self, at: i64) {
        let Some(current) = self.current.take() else {
            return;
        };
        // A clock that went back, or nothing to count: no session.
        if at <= current.started_at_ms {
            return;
        }
        if self.finished.len() >= MAX_HELD {
            self.finished.pop_front();
            self.dropped += 1;
        }
        self.finished.push_back(ScreenSession {
            seq: self.next_seq,
            started_at_ms: current.started_at_ms,
            ended_at_ms: at,
            app: current.front.app,
            app_name: current.front.app_name,
            title: current.front.window_title,
            watching: current.watching,
            continues: current.continues,
        });
        self.next_seq += 1;
    }

    fn begin(&mut self, now: i64, continues: bool) {
        if self.current.is_some() || !self.may_count(now) {
            return;
        }
        if let Some(front) = &self.front {
            self.current = Some(Current {
                started_at_ms: now,
                watching: self.config.watches(&front.app),
                front: front.clone(),
                continues,
            });
        }
    }

    /// Ends counting that may no longer go on, at the moment it had to stop, or starts it.
    fn settle(&mut self, now: i64) {
        if let Some(current) = &self.current {
            if !self.may_count(now) {
                // Cut at the end of the hours it started in, not up to 5 s later.
                let end = self
                    .config
                    .hours_end(current.started_at_ms)
                    .map_or(now, |end| end.min(now));
                self.end_current(end);
            }
            return;
        }
        self.begin(now, false);
    }

    pub fn configure(&mut self, config: ScreenConfig, now: i64) {
        // Settings that change how the current session counts start a new part of it.
        let had = self.current.is_some();
        self.end_current(now);
        self.config = config;
        if !self.config.enabled {
            self.front = None;
            self.idle_since = None;
        }
        self.begin(now, had);
    }

    /// Another window is in front (`None`: nothing worth counting).
    pub fn on_foreground(&mut self, front: Option<WindowContext>, now: i64) {
        if !self.config.enabled {
            return;
        }
        let unchanged = match (&self.front, &front) {
            (Some(a), Some(b)) => same_app(a, b) && a.window_title == b.window_title,
            (None, None) => true,
            _ => false,
        };
        if unchanged {
            return;
        }
        let continues =
            matches!((&self.current, &front), (Some(c), Some(f)) if same_app(&c.front, f));
        self.end_current(now);
        self.front = front;
        self.begin(now, continues);
    }

    /// Every few seconds: idle, a title the hook didn't report, the hours and the pause.
    pub fn on_tick(&mut self, now: i64, last_input_ms: i64, front: Option<WindowContext>) {
        if !self.config.enabled {
            return;
        }
        self.on_foreground(front, now);
        let watching = self
            .front
            .as_ref()
            .is_some_and(|front| self.config.watches(&front.app));
        let cutoff = i64::from(self.config.idle_cutoff_sec) * 1_000;
        match self.idle_since {
            Some(since) if last_input_ms > since || watching => self.idle_since = None,
            Some(_) => {}
            None if !watching && now - last_input_ms >= cutoff => {
                // Away since the last input, not since it was noticed.
                self.idle_since = Some(last_input_ms);
                if let Some(started) = self.current.as_ref().map(|c| c.started_at_ms) {
                    self.end_current(last_input_ms.max(started));
                }
            }
            None => {}
        }
        self.settle(now);
    }

    pub fn on_session(&mut self, event: SessionEvent, front: Option<WindowContext>, now: i64) {
        match event {
            SessionEvent::Locked => self.locked = true,
            SessionEvent::Unlocked => self.locked = false,
            SessionEvent::Suspending => self.asleep = true,
            SessionEvent::Resumed => self.asleep = false,
            SessionEvent::Foreground => return self.on_foreground(front, now),
        }
        if matches!(event, SessionEvent::Unlocked | SessionEvent::Resumed) && self.enabled() {
            self.front = front;
        }
        self.settle(now);
    }

    /// The finished sessions not yet acknowledged, with the current one cut at `now` so a long
    /// stretch in one app is saved too. Taking again before an ack returns them again.
    pub fn take(&mut self, now: i64) -> TakenSessions {
        if self.current.is_some() {
            self.end_current(now);
            self.begin(now, true);
        }
        TakenSessions {
            sessions: self.finished.iter().cloned().collect(),
            up_to: self.finished.back().map_or(0, |s| s.seq),
            dropped: self.dropped,
        }
    }

    /// Forgets sessions up to `up_to`, once they are written.
    pub fn ack(&mut self, up_to: u64) {
        self.finished.retain(|session| session.seq > up_to);
        self.dropped = 0;
    }

    /// **Forget the last hour**: drops everything held from `since` on. Time already written is
    /// deleted by the webview.
    pub fn forget_since(&mut self, since: i64, now: i64) {
        self.finished
            .retain(|session| session.started_at_ms < since);
        for session in &mut self.finished {
            session.ended_at_ms = session.ended_at_ms.min(since);
        }
        if let Some(started) = self.current.as_ref().map(|c| c.started_at_ms) {
            if started < since {
                // Keep the part before `since`, then go on from now.
                self.end_current(since);
                self.begin(now, true);
            } else if let Some(current) = &mut self.current {
                // Its earlier part is gone, so what is left is still the one visit.
                current.started_at_ms = now;
            }
        }
    }

    pub fn status(&self) -> ScreenStatus {
        ScreenStatus {
            counting: self.counting(),
            held: self.finished.len(),
        }
    }
}

// ------------------------------------------------------------------ Windows and the webview

static COLLECTOR: Mutex<Option<Collector>> = Mutex::new(None);

fn with_collector<T>(f: impl FnOnce(&mut Collector) -> T) -> T {
    let mut guard = COLLECTOR.lock().unwrap_or_else(|e| e.into_inner());
    f(guard.get_or_insert_with(Collector::new))
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

/// Whether the dock has turned screen time on.
pub fn enabled() -> bool {
    with_collector(|c| c.enabled())
}

/// The window in front, read only while screen time is on.
fn front_if_enabled() -> Option<Option<WindowContext>> {
    with_collector(|c| c.enabled()).then(screen_foreground)
}

#[cfg(windows)]
fn last_input_ms(now: i64) -> i64 {
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    let mut info = LASTINPUTINFO {
        cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    // SAFETY: info is sized for the call.
    if unsafe { GetLastInputInfo(&mut info) } == 0 {
        return now;
    }
    // SAFETY: no arguments. Both count milliseconds since start and wrap together.
    let idle = unsafe { GetTickCount() }.wrapping_sub(info.dwTime);
    now - i64::from(idle)
}

#[cfg(not(windows))]
fn last_input_ms(now: i64) -> i64 {
    now
}

/// Starts listening; nothing is read or held until the dock turns screen time on.
pub fn init<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    subscribe(move |event| {
        let Some(front) = front_if_enabled() else {
            return;
        };
        with_collector(|c| c.on_session(event, front, now_ms()));
        // Lock and sleep save what was held, while the webview still runs.
        if matches!(event, SessionEvent::Locked | SessionEvent::Suspending) {
            crate::error::warn_on_err(
                "emit screen:save",
                app.emit_to(crate::windows::DOCK, "screen:save", ()),
            );
        }
    });
    let ticker = std::thread::Builder::new()
        .name("screen-time".into())
        .spawn(|| loop {
            std::thread::sleep(std::time::Duration::from_millis(TICK_MS));
            if let Some(front) = front_if_enabled() {
                let now = now_ms();
                with_collector(|c| c.on_tick(now, last_input_ms(now), front));
            }
        });
    if let Err(error) = ticker {
        log::warn!("screen time: no ticker thread: {error}");
    }
}

#[tauri::command]
pub fn screen_configure(config: ScreenConfig) -> CommandResult<()> {
    config.check()?;
    let enabled = config.enabled;
    let now = now_ms();
    let front = if enabled { screen_foreground() } else { None };
    with_collector(|c| {
        c.configure(config, now);
        c.on_foreground(front, now);
    });
    log::debug!("screen time configured, on: {enabled}");
    Ok(())
}

#[tauri::command]
pub fn screen_take_sessions() -> CommandResult<TakenSessions> {
    let taken = with_collector(|c| c.take(now_ms()));
    if taken.dropped > 0 {
        log::warn!(
            "screen time: {} sessions dropped, none taken in time",
            taken.dropped
        );
    }
    log::debug!("screen time: {} sessions taken", taken.sessions.len());
    Ok(taken)
}

#[tauri::command]
pub fn screen_ack_sessions(up_to: u64) -> CommandResult<()> {
    with_collector(|c| c.ack(up_to));
    Ok(())
}

#[tauri::command]
pub fn screen_forget(since_ms: i64) -> CommandResult<()> {
    with_collector(|c| c.forget_since(since_ms, now_ms()));
    Ok(())
}

#[tauri::command]
pub fn screen_status() -> CommandResult<ScreenStatus> {
    Ok(with_collector(|c| c.status()))
}

#[cfg(test)]
mod tests {
    use super::*;

    const MIN: i64 = 60_000;
    const T0: i64 = 1_766_000_000_000;

    fn window(app: &str, title: &str) -> Option<WindowContext> {
        Some(WindowContext {
            app: app.to_owned(),
            app_name: app.trim_end_matches(".exe").to_owned(),
            window_title: title.to_owned(),
        })
    }

    fn config() -> ScreenConfig {
        ScreenConfig {
            enabled: true,
            recording_windows: None,
            paused_until_ms: None,
            idle_cutoff_sec: 180,
            watch_apps: vec!["Zoom.exe".to_owned()],
        }
    }

    fn on(config: ScreenConfig) -> Collector {
        let mut c = Collector::new();
        c.configure(config, T0);
        c
    }

    /// (app, start and end in minutes after T0, continues).
    fn spans(c: &mut Collector, now: i64) -> Vec<(String, i64, i64, bool)> {
        c.take(now)
            .sessions
            .into_iter()
            .map(|s| {
                (
                    s.app,
                    (s.started_at_ms - T0) / MIN,
                    (s.ended_at_ms - T0) / MIN,
                    s.continues,
                )
            })
            .collect()
    }

    fn span(app: &str, from: i64, to: i64, continues: bool) -> (String, i64, i64, bool) {
        (app.to_owned(), from, to, continues)
    }

    #[test]
    fn records_nothing_while_off() {
        let mut c = Collector::new();
        c.on_foreground(window("Code.exe", "a"), T0);
        c.on_tick(T0 + MIN, T0 + MIN, window("Code.exe", "a"));
        assert!(spans(&mut c, T0 + 2 * MIN).is_empty());
        assert!(!c.counting());
    }

    #[test]
    fn a_switch_ends_one_session_and_starts_the_next() {
        let mut c = on(config());
        c.on_foreground(window("Code.exe", "main.rs"), T0);
        c.on_foreground(window("WINWORD.EXE", "Notes"), T0 + 10 * MIN);
        c.on_foreground(None, T0 + 15 * MIN);
        assert_eq!(
            spans(&mut c, T0 + 20 * MIN),
            vec![
                span("Code.exe", 0, 10, false),
                span("WINWORD.EXE", 10, 15, false)
            ]
        );
    }

    #[test]
    fn a_new_title_in_the_same_app_continues_the_visit() {
        let mut c = on(config());
        c.on_foreground(window("Code.exe", "a.rs"), T0);
        // The tick sees the title change the hook didn't report.
        c.on_tick(T0 + 5 * MIN, T0 + 5 * MIN, window("code.exe", "b.rs"));
        let taken = c.take(T0 + 8 * MIN);
        assert_eq!(taken.sessions[0].title, "a.rs");
        assert_eq!(taken.sessions[1].title, "b.rs");
        assert!(taken.sessions[1].continues);
    }

    #[test]
    fn idle_ends_the_session_at_the_last_input_and_input_starts_it_again() {
        let mut c = on(config());
        c.on_foreground(window("Code.exe", "a"), T0);
        let last_input = T0 + 10 * MIN;
        // 2 minutes after the last input: not idle yet.
        c.on_tick(T0 + 12 * MIN, last_input, window("Code.exe", "a"));
        assert!(c.counting());
        // 3 minutes: idle, ended at the last input.
        c.on_tick(T0 + 13 * MIN, last_input, window("Code.exe", "a"));
        assert!(!c.counting());
        c.on_tick(T0 + 30 * MIN, last_input, window("Code.exe", "a"));
        assert!(!c.counting());
        // Back.
        c.on_tick(T0 + 31 * MIN, T0 + 31 * MIN, window("Code.exe", "a"));
        assert_eq!(
            spans(&mut c, T0 + 40 * MIN),
            vec![
                span("Code.exe", 0, 10, false),
                span("Code.exe", 31, 40, false)
            ]
        );
    }

    #[test]
    fn an_app_that_counts_while_you_watch_is_never_idle() {
        let mut c = on(config());
        c.on_foreground(window("zoom.exe", "Meeting"), T0);
        c.on_tick(T0 + 50 * MIN, T0, window("zoom.exe", "Meeting"));
        assert!(c.counting());
        let taken = c.take(T0 + 60 * MIN);
        assert_eq!(taken.sessions.len(), 1);
        assert!(taken.sessions[0].watching);
        assert_eq!(taken.sessions[0].ended_at_ms, T0 + 60 * MIN);
    }

    #[test]
    fn idle_ends_when_a_watched_app_comes_to_the_front() {
        let mut c = on(config());
        c.on_foreground(window("Code.exe", "a"), T0);
        c.on_tick(T0 + 4 * MIN, T0, window("Code.exe", "a"));
        assert!(!c.counting());
        c.on_tick(T0 + 5 * MIN, T0, window("Zoom.exe", "Call"));
        assert!(c.counting());
    }

    #[test]
    fn lock_and_sleep_end_counting_until_unlock_or_wake() {
        let mut c = on(config());
        c.on_foreground(window("Code.exe", "a"), T0);
        c.on_session(SessionEvent::Locked, None, T0 + 10 * MIN);
        // The lock screen's own foreground changes count for nothing.
        c.on_foreground(window("LockApp.exe", ""), T0 + 11 * MIN);
        c.on_tick(T0 + 12 * MIN, T0 + 12 * MIN, window("LockApp.exe", ""));
        assert!(!c.counting());
        c.on_session(
            SessionEvent::Unlocked,
            window("Code.exe", "a"),
            T0 + 20 * MIN,
        );
        c.on_session(SessionEvent::Suspending, None, T0 + 30 * MIN);
        c.on_session(
            SessionEvent::Resumed,
            window("chrome.exe", "x"),
            T0 + 90 * MIN,
        );
        assert_eq!(
            spans(&mut c, T0 + 95 * MIN),
            vec![
                span("Code.exe", 0, 10, false),
                span("Code.exe", 20, 30, false),
                span("chrome.exe", 90, 95, false),
            ]
        );
    }

    #[test]
    fn records_only_inside_the_hours_and_cuts_at_their_end() {
        let mut c = on(ScreenConfig {
            recording_windows: Some(vec![RecordingWindow {
                start_ms: T0 + 10 * MIN,
                end_ms: T0 + 20 * MIN,
            }]),
            ..config()
        });
        c.on_foreground(window("Code.exe", "a"), T0);
        assert!(!c.counting());
        c.on_tick(T0 + 10 * MIN, T0 + 10 * MIN, window("Code.exe", "a"));
        assert!(c.counting());
        // Noticed a few seconds after the end, cut at the end.
        c.on_tick(
            T0 + 20 * MIN + 4_000,
            T0 + 20 * MIN,
            window("Code.exe", "a"),
        );
        assert!(!c.counting());
        assert_eq!(
            spans(&mut c, T0 + 30 * MIN),
            vec![span("Code.exe", 10, 20, false)]
        );
    }

    #[test]
    fn a_pause_stops_counting_until_it_ends() {
        let mut c = on(config());
        c.on_foreground(window("Code.exe", "a"), T0);
        c.configure(
            ScreenConfig {
                paused_until_ms: Some(T0 + 70 * MIN),
                ..config()
            },
            T0 + 10 * MIN,
        );
        assert!(!c.counting());
        c.on_tick(T0 + 69 * MIN, T0 + 69 * MIN, window("Code.exe", "a"));
        assert!(!c.counting());
        c.on_tick(T0 + 70 * MIN, T0 + 70 * MIN, window("Code.exe", "a"));
        assert!(c.counting());
        assert_eq!(
            spans(&mut c, T0 + 75 * MIN),
            vec![
                span("Code.exe", 0, 10, false),
                span("Code.exe", 70, 75, false)
            ]
        );
    }

    #[test]
    fn turning_off_drops_the_window_and_stops() {
        let mut c = on(config());
        c.on_foreground(window("Code.exe", "a"), T0);
        c.configure(ScreenConfig::off(), T0 + 5 * MIN);
        c.on_foreground(window("WINWORD.EXE", "x"), T0 + 6 * MIN);
        assert!(!c.counting());
        assert_eq!(
            spans(&mut c, T0 + 10 * MIN),
            vec![span("Code.exe", 0, 5, false)]
        );
    }

    #[test]
    fn take_cuts_a_long_session_and_keeps_everything_until_acked() {
        let mut c = on(config());
        c.on_foreground(window("Code.exe", "a"), T0);
        let first = c.take(T0 + 15 * MIN);
        assert_eq!(first.sessions.len(), 1);
        // The write failed: taken again, with what came since.
        let again = c.take(T0 + 30 * MIN);
        assert_eq!(again.sessions.len(), 2);
        assert!(again.sessions[1].continues);
        c.ack(first.up_to);
        let rest = c.take(T0 + 30 * MIN);
        assert_eq!(rest.sessions, again.sessions[1..]);
        c.ack(rest.up_to);
        assert!(c.take(T0 + 30 * MIN).sessions.is_empty());
        assert_eq!(c.take(T0 + 30 * MIN).up_to, 0);
    }

    #[test]
    fn an_ack_keeps_sessions_finished_after_the_take() {
        let mut c = on(config());
        c.on_foreground(window("Code.exe", "a"), T0);
        let taken = c.take(T0 + 5 * MIN);
        c.on_foreground(window("WINWORD.EXE", "x"), T0 + 7 * MIN);
        c.ack(taken.up_to);
        assert_eq!(
            spans(&mut c, T0 + 9 * MIN),
            vec![
                span("Code.exe", 5, 7, true),
                span("WINWORD.EXE", 7, 9, false)
            ]
        );
    }

    #[test]
    fn forget_drops_what_was_held_since_then() {
        let mut c = on(config());
        c.on_foreground(window("Code.exe", "a"), T0);
        c.on_foreground(window("WINWORD.EXE", "x"), T0 + 40 * MIN);
        c.on_foreground(window("chrome.exe", "y"), T0 + 70 * MIN);
        c.on_foreground(window("Code.exe", "a"), T0 + 80 * MIN);
        c.forget_since(T0 + 50 * MIN, T0 + 110 * MIN);
        assert_eq!(
            spans(&mut c, T0 + 120 * MIN),
            vec![
                span("Code.exe", 0, 40, false),
                span("WINWORD.EXE", 40, 50, false),
                span("Code.exe", 110, 120, false),
            ]
        );
    }

    #[test]
    fn a_clock_that_goes_back_makes_no_session() {
        let mut c = on(config());
        c.on_foreground(window("Code.exe", "a"), T0);
        c.on_foreground(window("WINWORD.EXE", "x"), T0 - MIN);
        assert!(spans(&mut c, T0 + MIN)
            .iter()
            .all(|(app, ..)| app == "WINWORD.EXE"));
    }

    #[test]
    fn holds_a_bounded_number_and_says_how_many_were_dropped() {
        let mut c = on(config());
        for n in 0..(MAX_HELD as i64 + 5) {
            let app = if n % 2 == 0 { "a.exe" } else { "b.exe" };
            c.on_foreground(window(app, ""), T0 + n * 1_000);
        }
        let taken = c.take(T0 + (MAX_HELD as i64 + 10) * 1_000);
        assert_eq!(taken.sessions.len(), MAX_HELD);
        assert!(taken.dropped >= 5);
    }

    #[test]
    fn checks_the_config() {
        assert!(config().check().is_ok());
        let bad = [
            ScreenConfig {
                idle_cutoff_sec: 10,
                ..config()
            },
            ScreenConfig {
                recording_windows: Some(vec![RecordingWindow {
                    start_ms: T0,
                    end_ms: T0,
                }]),
                ..config()
            },
            ScreenConfig {
                watch_apps: vec![String::new()],
                ..config()
            },
        ];
        for config in bad {
            assert_eq!(config.check().unwrap_err().code, "invalid_screen_time");
        }
    }

    #[test]
    fn config_comes_from_the_dock_in_camel_case_and_nothing_else() {
        let json = r#"{"enabled":true,"recordingWindows":[{"startMs":1,"endMs":2}],
            "pausedUntilMs":null,"idleCutoffSec":180,"watchApps":["Zoom.exe"]}"#;
        let parsed: ScreenConfig = serde_json::from_str(json).unwrap();
        assert_eq!(parsed.recording_windows.unwrap()[0].end_ms, 2);
        let extra = json.replace("\"enabled\"", "\"extra\":1,\"enabled\"");
        assert!(serde_json::from_str::<ScreenConfig>(&extra).is_err());
    }
}
