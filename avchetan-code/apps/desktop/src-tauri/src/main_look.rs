//! The main window's frame in your theme (docs/product/new-look.md §1, ADR-0040): Windows 11's
//! Mica behind it while Mica is the theme, and otherwise a title bar in the theme's colours.
//!
//! On Windows 11 the window is created transparent so Mica can show through; the page stays
//! see-through only when this says Mica is on, and otherwise draws its own background. A
//! transparent window's title bar is black unless given a colour, so every other theme gives one.
//! Windows 10 has neither Mica nor title bar colours, and keeps an ordinary window.

use serde::Deserialize;
use tauri::{AppHandle, Manager, Runtime, WebviewWindow};

use crate::windows::MAIN;

/// Windows 11's first build: Mica and title bar colours need it.
const FIRST_WINDOWS_11_BUILD: u32 = 22_000;

/// The title bar's colours, `#rrggbb` (the theme's page and text colours).
#[derive(Debug, Deserialize)]
pub struct Caption {
    background: String,
    text: String,
}

/// Whether this Windows can put Mica behind a window (and so makes the main window transparent).
pub fn can_show_mica() -> bool {
    #[cfg(windows)]
    {
        has_mica(windows_version::OsVersion::current().build)
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// Puts Mica behind the main window (`mica`), tinted light or `dark` as the page is, or takes it
/// away and colours the title bar with `caption`. True only when Windows put Mica there.
#[tauri::command]
pub fn main_material(app: AppHandle, mica: bool, dark: bool, caption: Caption) -> bool {
    let Some(main) = app.get_webview_window(MAIN) else {
        return false;
    };
    if !can_show_mica() {
        return false;
    }
    apply(&main, mica, dark, &caption)
}

fn apply<R: Runtime>(main: &WebviewWindow<R>, mica: bool, dark: bool, caption: &Caption) -> bool {
    #[cfg(windows)]
    {
        if mica {
            match window_vibrancy::apply_mica(main, Some(dark)) {
                Ok(()) => {
                    // Windows' own colours, so Mica shows through the title bar too.
                    set_caption(main, DEFAULT_COLOR, DEFAULT_COLOR);
                    return true;
                }
                Err(error) => log::warn!("main window mica: {error}"),
            }
        } else {
            // Clearing a window that never had it fails harmlessly; nothing to report.
            let _ = window_vibrancy::clear_mica(main);
        }
        set_caption(
            main,
            colorref(&caption.background).unwrap_or(DEFAULT_COLOR),
            colorref(&caption.text).unwrap_or(DEFAULT_COLOR),
        );
        false
    }
    #[cfg(not(windows))]
    {
        let _ = (main, mica, dark, caption);
        false
    }
}

/// `DWMWA_COLOR_DEFAULT`: Windows chooses.
#[cfg(windows)]
const DEFAULT_COLOR: u32 = 0xFFFF_FFFF;

#[cfg(windows)]
fn set_caption<R: Runtime>(main: &WebviewWindow<R>, background: u32, text: u32) {
    use windows_sys::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR,
    };
    let Ok(hwnd) = main.hwnd() else {
        return;
    };
    for (attribute, value) in [(DWMWA_CAPTION_COLOR, background), (DWMWA_TEXT_COLOR, text)] {
        // SAFETY: a live window handle, and a pointer to a value of the attribute's size.
        let result = unsafe {
            DwmSetWindowAttribute(
                hwnd.0 as _,
                attribute as u32,
                std::ptr::from_ref(&value).cast(),
                std::mem::size_of_val(&value) as u32,
            )
        };
        if result != 0 {
            log::warn!("main window title bar colour: {result:#x}");
        }
    }
}

/// `#rrggbb` as Windows' COLORREF (`0x00bbggrr`).
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn colorref(hex: &str) -> Option<u32> {
    let digits = hex.strip_prefix('#').filter(|digits| digits.len() == 6)?;
    let rgb = u32::from_str_radix(digits, 16).ok()?;
    Some(((rgb & 0xFF) << 16) | (rgb & 0xFF00) | ((rgb >> 16) & 0xFF))
}

/// Whether a Windows build has Mica.
#[cfg_attr(not(windows), allow(dead_code))]
fn has_mica(build: u32) -> bool {
    build >= FIRST_WINDOWS_11_BUILD
}

#[cfg(test)]
mod tests {
    use super::{colorref, has_mica};

    #[test]
    fn only_windows_11_has_mica() {
        assert!(!has_mica(19_045));
        assert!(has_mica(22_000));
        assert!(has_mica(26_100));
    }

    #[test]
    fn colours_turn_into_colorrefs() {
        assert_eq!(colorref("#1f6ac0"), Some(0x00C0_6A1F));
        assert_eq!(colorref("#FFFFFF"), Some(0x00FF_FFFF));
        assert_eq!(colorref("rgba(0,0,0,0.5)"), None);
        assert_eq!(colorref("#fff"), None);
        assert_eq!(colorref("#gggggg"), None);
    }
}
