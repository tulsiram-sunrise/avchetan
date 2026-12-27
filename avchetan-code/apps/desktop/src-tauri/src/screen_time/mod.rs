//! Screen time's collector (docs/product/screen-time.md §2, ADR-0038). Rust only collects: which
//! app was in front, from when to when, held in memory. TypeScript takes the finished sessions,
//! filters them, matches rules, adds them up into hours and acknowledges them; titles never reach
//! the disk. The recording hours and the pause are checked here, so nothing outside them is held.
//!
//! `Collector` is the whole logic, with times passed in (tested below); the rest feeds it from
//! Windows' events and a 5-second tick.

mod collector;
mod config;
pub mod icons;

use std::collections::HashMap;
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Runtime};

use crate::context::{screen_foreground, WindowContext};
use crate::error::CommandResult;
use crate::session::{subscribe, SessionEvent};
pub use collector::{Collector, ScreenStatus, TakenSessions};
pub use config::ScreenConfig;

/// How often idle and the window's title are checked.
const TICK_MS: u64 = 5_000;
/// Sessions held while the webview doesn't take them (about two weeks of a busy PC); the oldest
/// go first.
const MAX_HELD: usize = 20_000;
const MAX_WINDOWS: usize = 64;
const MAX_WATCH_APPS: usize = 200;
const MAX_APP_LEN: usize = 260;

// Windows and the webview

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

/// The icons of apps whose time was just written, from the programs' own files. Async: reading
/// them must not hold up the windows.
#[tauri::command(async)]
pub fn screen_app_icons(apps: Vec<String>) -> CommandResult<HashMap<String, String>> {
    let asked = apps.len();
    let icons = icons::icons_of(apps);
    log::debug!("screen time: {} of {asked} app icons read", icons.len());
    Ok(icons)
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
