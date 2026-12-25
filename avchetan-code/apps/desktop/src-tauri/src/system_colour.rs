//! Windows' colours for Settings → Appearance → Colours (docs/product/new-look.md §6): the accent
//! colour Windows uses (for *Follow Windows' accent colour*) and Windows' own colour picker
//! (**More…**).

use serde::Serialize;
#[cfg(windows)]
use std::sync::Mutex;

/// Windows' accent in the shades Windows itself uses for text and links: a darker one on light
/// backgrounds, a lighter one on dark.
#[derive(Serialize, Debug, PartialEq)]
pub struct SystemAccent {
    light: String,
    dark: String,
}

/// `#rrggbb` from red, green and blue.
fn hex(r: u8, g: u8, b: u8) -> String {
    format!("#{r:02x}{g:02x}{b:02x}")
}

/// `#rrggbb` from Windows' COLORREF (`0x00bbggrr`).
#[cfg_attr(not(windows), allow(dead_code))]
fn from_colorref(value: u32) -> String {
    let [r, g, b, _] = value.to_le_bytes();
    hex(r, g, b)
}

#[cfg(windows)]
fn read_accent() -> Option<SystemAccent> {
    use ::windows::UI::ViewManagement::{UIColorType, UISettings};
    let settings = UISettings::new().ok()?;
    let shade = |kind: UIColorType| {
        settings
            .GetColorValue(kind)
            .ok()
            .map(|color| hex(color.R, color.G, color.B))
    };
    Some(SystemAccent {
        light: shade(UIColorType::AccentDark1)?,
        dark: shade(UIColorType::AccentLight2)?,
    })
}

#[cfg(not(windows))]
fn read_accent() -> Option<SystemAccent> {
    None
}

/// Null when Windows doesn't say (older builds, or not Windows).
#[tauri::command]
pub fn system_accent() -> Option<SystemAccent> {
    read_accent()
}

/// The picker's sixteen custom colours, kept while the app runs as Windows' own apps do.
#[cfg(windows)]
static CUSTOM: Mutex<[u32; 16]> = Mutex::new([0x00FF_FFFF; 16]);

#[cfg(windows)]
fn choose<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>, initial: &str) -> Option<String> {
    use windows_sys::Win32::UI::Controls::Dialogs::{
        ChooseColorW, CC_FULLOPEN, CC_RGBINIT, CHOOSECOLORW,
    };
    let owner = window
        .hwnd()
        .map(|hwnd| hwnd.0)
        .unwrap_or(std::ptr::null_mut());
    let mut custom = CUSTOM.lock().ok()?;
    let mut dialog = CHOOSECOLORW {
        lStructSize: std::mem::size_of::<CHOOSECOLORW>() as u32,
        hwndOwner: owner as _,
        rgbResult: crate::main_look::colorref(initial).unwrap_or(0),
        lpCustColors: custom.as_mut_ptr(),
        Flags: CC_RGBINIT | CC_FULLOPEN,
        ..Default::default()
    };
    // SAFETY: a filled-in struct of its own size whose custom-colour pointer lives (behind the
    // lock) until the modal dialog returns.
    let chosen = unsafe { ChooseColorW(&mut dialog) };
    (chosen != 0).then(|| from_colorref(dialog.rgbResult))
}

#[cfg(not(windows))]
fn choose<R: tauri::Runtime>(_window: &tauri::WebviewWindow<R>, _initial: &str) -> Option<String> {
    None
}

/// Opens Windows' colour picker over the window, starting on `initial` (`#rrggbb`); the colour
/// chosen, or null when closed with Cancel. Not async, so it runs on the main thread, where a
/// modal dialog belongs.
#[tauri::command]
pub fn colour_pick<R: tauri::Runtime>(
    window: tauri::WebviewWindow<R>,
    initial: String,
) -> Option<String> {
    choose(&window, &initial)
}

#[cfg(test)]
mod tests {
    use super::{from_colorref, hex};

    #[test]
    fn writes_hex() {
        assert_eq!(hex(0x1f, 0x6a, 0xc0), "#1f6ac0");
        assert_eq!(hex(0, 0, 0), "#000000");
    }

    #[test]
    fn reads_colorref_as_rgb() {
        assert_eq!(from_colorref(0x00c0_6a1f), "#1f6ac0");
        assert_eq!(
            crate::main_look::colorref("#1f6ac0").map(from_colorref),
            Some("#1f6ac0".to_owned())
        );
    }
}
