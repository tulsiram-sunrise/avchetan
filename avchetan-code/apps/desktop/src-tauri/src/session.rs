//! Windows' session and window events, on one hidden window's thread: the PC locked or unlocked,
//! going to sleep or waking, and a new window in front. App lock and screen time subscribe.
//! A foreground change carries no details: a subscriber that wants them reads the window itself,
//! and only when it needs to.

use std::sync::{Mutex, Once};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SessionEvent {
    Locked,
    Unlocked,
    /// Sleep, hibernate or shutdown is starting.
    Suspending,
    Resumed,
    /// Another window came to the front (`EVENT_SYSTEM_FOREGROUND`).
    Foreground,
}

type Listener = Box<dyn Fn(SessionEvent) + Send + Sync>;

static LISTENERS: Mutex<Vec<Listener>> = Mutex::new(Vec::new());

/// Calls `listener` on the watch thread for every event; it must return quickly.
pub fn subscribe(listener: impl Fn(SessionEvent) + Send + Sync + 'static) {
    LISTENERS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .push(Box::new(listener));
    start();
}

fn dispatch(event: SessionEvent) {
    for listener in LISTENERS.lock().unwrap_or_else(|e| e.into_inner()).iter() {
        listener(event);
    }
}

fn start() {
    static STARTED: Once = Once::new();
    STARTED.call_once(|| {
        #[cfg(windows)]
        win::spawn();
    });
}

/// What a window message means, if anything (pure, for tests).
#[cfg(any(windows, test))]
fn event_of(message: u32, wparam: usize) -> Option<SessionEvent> {
    /// wtsapi32.h and winuser.h.
    const WM_WTSSESSION_CHANGE: u32 = 0x02B1;
    const WM_POWERBROADCAST: u32 = 0x0218;
    const WTS_SESSION_LOCK: usize = 0x7;
    const WTS_SESSION_UNLOCK: usize = 0x8;
    const PBT_APMSUSPEND: usize = 0x4;
    const PBT_APMRESUMESUSPEND: usize = 0x7;
    const PBT_APMRESUMEAUTOMATIC: usize = 0x12;
    match (message, wparam) {
        (WM_WTSSESSION_CHANGE, WTS_SESSION_LOCK) => Some(SessionEvent::Locked),
        (WM_WTSSESSION_CHANGE, WTS_SESSION_UNLOCK) => Some(SessionEvent::Unlocked),
        (WM_POWERBROADCAST, PBT_APMSUSPEND) => Some(SessionEvent::Suspending),
        // Windows sends both on a wake the user started; a second Resumed changes nothing.
        (WM_POWERBROADCAST, PBT_APMRESUMESUSPEND | PBT_APMRESUMEAUTOMATIC) => {
            Some(SessionEvent::Resumed)
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_lock_sleep_and_wake_messages() {
        assert_eq!(event_of(0x02B1, 0x7), Some(SessionEvent::Locked));
        assert_eq!(event_of(0x02B1, 0x8), Some(SessionEvent::Unlocked));
        assert_eq!(event_of(0x0218, 0x4), Some(SessionEvent::Suspending));
        assert_eq!(event_of(0x0218, 0x7), Some(SessionEvent::Resumed));
        assert_eq!(event_of(0x0218, 0x12), Some(SessionEvent::Resumed));
        // A remote connection, a battery change: nothing.
        assert_eq!(event_of(0x02B1, 0x1), None);
        assert_eq!(event_of(0x0218, 0xA), None);
        assert_eq!(event_of(0x0010, 0), None);
    }
}

#[cfg(windows)]
mod win {
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::System::RemoteDesktop::{
        WTSRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION,
    };
    use windows_sys::Win32::UI::Accessibility::{SetWinEventHook, HWINEVENTHOOK};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
        TranslateMessage, EVENT_SYSTEM_FOREGROUND, MSG, WINEVENT_OUTOFCONTEXT, WNDCLASSW,
        WS_OVERLAPPED,
    };

    use super::{dispatch, event_of, SessionEvent};

    unsafe extern "system" fn window_proc(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if let Some(event) = event_of(message, wparam) {
            dispatch(event);
        }
        // SAFETY: the arguments are the ones Windows passed in.
        unsafe { DefWindowProcW(hwnd, message, wparam, lparam) }
    }

    unsafe extern "system" fn foreground_changed(
        _hook: HWINEVENTHOOK,
        _event: u32,
        _hwnd: HWND,
        _object: i32,
        _child: i32,
        _thread: u32,
        _time: u32,
    ) {
        dispatch(SessionEvent::Foreground);
    }

    pub fn spawn() {
        std::thread::Builder::new()
            .name("session-watch".into())
            // SAFETY: every handle is made and used on this thread; the loop keeps it alive.
            .spawn(|| unsafe {
                let class_name: Vec<u16> = "AvchetanSessionWatch\0".encode_utf16().collect();
                let instance = GetModuleHandleW(std::ptr::null());
                let class = WNDCLASSW {
                    lpfnWndProc: Some(window_proc),
                    hInstance: instance,
                    lpszClassName: class_name.as_ptr(),
                    ..std::mem::zeroed()
                };
                RegisterClassW(&class);
                // Never shown: a top-level window, because message-only windows miss both
                // broadcasts.
                let hwnd = CreateWindowExW(
                    0,
                    class_name.as_ptr(),
                    class_name.as_ptr(),
                    WS_OVERLAPPED,
                    0,
                    0,
                    0,
                    0,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    instance,
                    std::ptr::null(),
                );
                if hwnd.is_null() {
                    log::warn!("session watch: no window");
                    return;
                }
                if WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION) == 0 {
                    log::warn!("session watch: not registered");
                }
                // Out of context: the callback runs on this thread, from its message loop.
                let hook = SetWinEventHook(
                    EVENT_SYSTEM_FOREGROUND,
                    EVENT_SYSTEM_FOREGROUND,
                    std::ptr::null_mut(),
                    Some(foreground_changed),
                    0,
                    0,
                    WINEVENT_OUTOFCONTEXT,
                );
                if hook.is_null() {
                    log::warn!("session watch: no foreground hook");
                }
                let mut message: MSG = std::mem::zeroed();
                while GetMessageW(&mut message, std::ptr::null_mut(), 0, 0) > 0 {
                    TranslateMessage(&message);
                    DispatchMessageW(&message);
                }
            })
            .map_err(|error| log::warn!("session watch: no thread: {error}"))
            .ok();
    }
}
