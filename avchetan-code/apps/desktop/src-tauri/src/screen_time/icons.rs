//! The recorded programs' icons (docs/product/phone-screen-time.md §5, ADR-0041): taken from each
//! program's own file as a 48 × 48 px PNG of at most 8 KB. Program paths can hold a user name, so
//! they stay in this module's memory: never handed to the webview, never logged.

use std::collections::HashMap;
use std::sync::Mutex;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;

pub const ICON_PX: u32 = 48;
const MAX_ICON_BYTES: usize = 8 * 1024;
/// Far more programs than a PC runs between two starts of Avchetan.
const MAX_PROGRAMS: usize = 1_000;

/// Where each program seen in front is, by its file name in lower case.
static PROGRAMS: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

fn with_programs<T>(f: impl FnOnce(&mut HashMap<String, String>) -> T) -> T {
    let mut guard = PROGRAMS.lock().unwrap_or_else(|e| e.into_inner());
    f(guard.get_or_insert_with(HashMap::new))
}

/// The program `app` was just in front, running from `path`.
pub fn remember(app: &str, path: &str) {
    let key = app.to_lowercase();
    with_programs(|programs| {
        if programs.get(&key).is_some_and(|known| known == path) {
            return;
        }
        if programs.len() < MAX_PROGRAMS || programs.contains_key(&key) {
            programs.insert(key, path.to_owned());
        }
    });
}

/// Each app's icon as a base64 PNG, for those that have one.
pub fn icons_of(apps: Vec<String>) -> HashMap<String, String> {
    apps.into_iter()
        .filter_map(|app| {
            let path = with_programs(|programs| programs.get(&app.to_lowercase()).cloned())?;
            let png = icon_png(read_icon(&path)?)?;
            Some((app, STANDARD.encode(png)))
        })
        .collect()
}

/// A `ICON_PX` square of RGBA pixels as a PNG; one over 8 KB loses its finest shades. `None` when
/// even that is too big, or for a picture with nothing in it.
fn icon_png(mut rgba: Vec<u8>) -> Option<Vec<u8>> {
    if rgba.as_chunks::<4>().0.iter().all(|pixel| pixel[3] == 0) {
        return None;
    }
    for mask in [0xFF, 0xF0, 0xE0] {
        for byte in &mut rgba {
            *byte &= mask;
        }
        let png = encode(&rgba)?;
        if png.len() <= MAX_ICON_BYTES {
            return Some(png);
        }
    }
    None
}

fn encode(rgba: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, ICON_PX, ICON_PX);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_compression(png::Compression::High);
    let mut writer = encoder.write_header().ok()?;
    writer.write_image_data(rgba).ok()?;
    writer.finish().ok()?;
    Some(out)
}

#[cfg(not(windows))]
fn read_icon(_path: &str) -> Option<Vec<u8>> {
    None
}

#[cfg(windows)]
use win::read_icon;

#[cfg(windows)]
mod win {
    use windows_sys::Win32::Graphics::Gdi::{
        DeleteObject, GetDC, GetDIBits, ReleaseDC, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
        DIB_RGB_COLORS, HBITMAP,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        DestroyIcon, GetIconInfo, PrivateExtractIconsW, HICON, ICONINFO,
    };

    use super::ICON_PX;

    const SIDE: i32 = ICON_PX as i32;
    /// `PrivateExtractIconsW` takes a path of exactly this many characters.
    const MAX_PATH: usize = 260;

    /// The program file's first icon, at 48 px (Windows picks the nearest size it has and scales
    /// it), as RGBA. `None` for a program without one: it shows its first letter instead.
    pub fn read_icon(path: &str) -> Option<Vec<u8>> {
        let mut file = [0u16; MAX_PATH];
        let units: Vec<u16> = path.encode_utf16().collect();
        // Room for the final NUL.
        if units.len() >= MAX_PATH {
            return None;
        }
        file[..units.len()].copy_from_slice(&units);
        let mut icon: HICON = std::ptr::null_mut();
        // SAFETY: file is a NUL-terminated buffer of MAX_PATH; one icon handle is asked for.
        let found = unsafe {
            PrivateExtractIconsW(
                file.as_ptr(),
                0,
                SIDE,
                SIDE,
                &mut icon,
                std::ptr::null_mut(),
                1,
                0,
            )
        };
        // 0 is no icon, u32::MAX a file that isn't there.
        if found != 1 || icon.is_null() {
            return None;
        }
        let pixels = pixels_of(icon);
        // SAFETY: extracted above, destroyed once.
        unsafe { DestroyIcon(icon) };
        pixels
    }

    fn pixels_of(icon: HICON) -> Option<Vec<u8>> {
        // SAFETY: ICONINFO is plain data that GetIconInfo fills in.
        let mut info: ICONINFO = unsafe { std::mem::zeroed() };
        // SAFETY: icon is live; info is a valid out pointer.
        if unsafe { GetIconInfo(icon, &mut info) } == 0 {
            return None;
        }
        // A two-colour icon has only a mask; nothing current ships one.
        let colour = (!info.hbmColor.is_null())
            .then(|| bits(info.hbmColor))
            .flatten();
        let mask = bits(info.hbmMask);
        // SAFETY: both bitmaps are ours to delete; deleting null does nothing.
        unsafe {
            DeleteObject(info.hbmColor);
            DeleteObject(info.hbmMask);
        }
        Some(rgba(colour?, mask?))
    }

    /// Windows' BGRA as RGBA. An icon from before 32-bit ones has no alpha: its mask says which
    /// pixels are clear (white).
    pub(super) fn rgba(mut pixels: Vec<u8>, mask: Vec<u8>) -> Vec<u8> {
        let no_alpha = pixels.as_chunks::<4>().0.iter().all(|pixel| pixel[3] == 0);
        let clear = mask.as_chunks::<4>().0;
        for (pixel, clear) in pixels.as_chunks_mut::<4>().0.iter_mut().zip(clear) {
            pixel.swap(0, 2);
            if no_alpha {
                pixel[3] = if clear[0] == 0 { 255 } else { 0 };
            }
        }
        pixels
    }

    /// A bitmap's pixels, 32 bits each, top row first.
    fn bits(bitmap: HBITMAP) -> Option<Vec<u8>> {
        // SAFETY: BITMAPINFO is plain data; zero is a valid value for every field.
        let mut info: BITMAPINFO = unsafe { std::mem::zeroed() };
        info.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: SIDE,
            // Negative: from the top.
            biHeight: -SIDE,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB,
            ..info.bmiHeader
        };
        let mut pixels = vec![0u8; (ICON_PX * ICON_PX * 4) as usize];
        // SAFETY: null asks for the screen's device context, released below.
        let screen = unsafe { GetDC(std::ptr::null_mut()) };
        if screen.is_null() {
            return None;
        }
        // SAFETY: pixels has room for ICON_PX rows of ICON_PX 32-bit pixels, as info says.
        let rows = unsafe {
            GetDIBits(
                screen,
                bitmap,
                0,
                ICON_PX,
                pixels.as_mut_ptr().cast(),
                &mut info,
                DIB_RGB_COLORS,
            )
        };
        // SAFETY: got above, released once.
        unsafe { ReleaseDC(std::ptr::null_mut(), screen) };
        (rows == SIDE).then_some(pixels)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PIXELS: usize = (ICON_PX * ICON_PX) as usize;
    /// `APP_ICON_PNG_START` in packages/db: what every 48 × 48 PNG begins with.
    const PNG_START: &str = "iVBORw0KGgoAAAANSUhEUgAAADAAAAAw";

    #[test]
    fn a_picture_with_nothing_in_it_is_no_icon() {
        assert_eq!(icon_png(vec![0; PIXELS * 4]), None);
    }

    #[test]
    fn a_noisy_picture_still_fits_in_8_kb() {
        // A simple generator, so the test is the same every time.
        let mut seed = 7u32;
        let noise = (0..PIXELS * 4)
            .map(|_| {
                seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
                (seed >> 16) as u8
            })
            .collect();
        let png = icon_png(noise).expect("coarser shades fit");
        assert!(png.len() <= MAX_ICON_BYTES);
        assert!(STANDARD.encode(png).starts_with(PNG_START));
    }

    #[cfg(windows)]
    #[test]
    fn an_old_icons_mask_says_what_is_clear() {
        let colour = vec![1, 2, 3, 0, 4, 5, 6, 0];
        let mask = vec![0, 0, 0, 0, 255, 255, 255, 0];
        assert_eq!(win::rgba(colour, mask), [3, 2, 1, 255, 6, 5, 4, 0]);
    }

    #[cfg(windows)]
    #[test]
    fn takes_a_system_programs_icon_and_leaves_out_what_has_none() {
        let explorer = std::env::var("WINDIR").unwrap() + "\\explorer.exe";
        remember("Icon-Test.exe", &explorer);
        remember("gone-test.exe", "C:\\not here\\gone-test.exe");
        let asked = ["icon-test.EXE", "gone-test.exe", "never-seen-test.exe"];
        let icons = icons_of(asked.map(str::to_owned).to_vec());
        assert_eq!(icons.len(), 1);
        assert!(icons["icon-test.EXE"].starts_with(PNG_START));
    }
}
