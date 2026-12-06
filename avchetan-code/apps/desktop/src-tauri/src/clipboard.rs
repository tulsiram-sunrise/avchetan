//! Clipboard snap (docs/product/clipboard-snap.md): the clipboard's text, read only when the
//! clipboard shortcut fires. Text only, cut here so at most `MAX_BYTES` reach the webview. The
//! switch and the deny-list are applied in TypeScript (`filterClipboard` in @avchetan/core).

use serde::Serialize;

/// 4 KB of UTF-8, as stored in `raw_logs.context.clipboard`.
pub const MAX_BYTES: usize = 4096;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum ClipboardRead {
    Text { text: String, cut: bool },
    None { none: NoText },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum NoText {
    /// Nothing on the clipboard.
    Empty,
    /// An image, files or another format without text.
    NotText,
    /// Marked by the app that copied it as not for clipboard history (password managers).
    Private,
    /// Another app kept the clipboard open.
    Busy,
}

/// `\r\n` and lone `\r` become `\n`; then at most `max_bytes` of UTF-8, cut at a character
/// boundary. `cut` is true when anything was left out.
pub fn cut_text(text: &str, max_bytes: usize) -> (String, bool) {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    if normalized.len() <= max_bytes {
        return (normalized, false);
    }
    let mut end = max_bytes;
    while !normalized.is_char_boundary(end) {
        end -= 1;
    }
    (normalized[..end].to_owned(), true)
}

/// Reads the clipboard's text now. Never fails: when there is no text, says why.
pub fn read_clipboard_text() -> ClipboardRead {
    read(MAX_BYTES)
}

#[cfg(windows)]
fn read(max_bytes: usize) -> ClipboardRead {
    win::read(max_bytes)
}

#[cfg(not(windows))]
fn read(_max_bytes: usize) -> ClipboardRead {
    ClipboardRead::None {
        none: NoText::Empty,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn short_text_is_kept_with_line_endings_made_newlines() {
        assert_eq!(
            cut_text("a\r\nb\rc\n", 100),
            ("a\nb\nc\n".to_owned(), false)
        );
    }

    #[test]
    fn long_text_is_cut_at_a_character_boundary() {
        // "é" is two bytes: 4097 bytes in all, and byte 4096 falls inside the last "é".
        let text = format!("{}é", "a".repeat(4095));
        let (kept, cut) = cut_text(&text, MAX_BYTES);
        assert!(cut);
        assert_eq!(kept, "a".repeat(4095));
    }

    #[test]
    fn exactly_the_limit_is_not_cut() {
        let text = "x".repeat(MAX_BYTES);
        assert_eq!(cut_text(&text, MAX_BYTES), (text.clone(), false));
    }

    #[test]
    fn no_text_serializes_as_its_reason() {
        let json = serde_json::to_string(&ClipboardRead::None {
            none: NoText::NotText,
        })
        .unwrap();
        assert_eq!(json, r#"{"none":"not_text"}"#);
        let json = serde_json::to_string(&ClipboardRead::Text {
            text: "hi".into(),
            cut: false,
        })
        .unwrap();
        assert_eq!(json, r#"{"text":"hi","cut":false}"#);
    }
}

#[cfg(windows)]
mod win {
    use std::time::Duration;

    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, CountClipboardFormats, GetClipboardData, IsClipboardFormatAvailable,
        OpenClipboard, RegisterClipboardFormatW,
    };
    use windows_sys::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};

    use super::{cut_text, ClipboardRead, NoText};

    /// `CF_UNICODETEXT` (Win32_System_Ole, which we don't otherwise need).
    const CF_UNICODETEXT: u32 = 13;
    /// Another app may hold the clipboard for a moment, for example while copying.
    const OPEN_TRIES: u32 = 5;
    const OPEN_WAIT: Duration = Duration::from_millis(20);

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// Closes the clipboard when dropped, so every return path closes it once.
    struct Open;

    impl Open {
        fn new() -> Option<Self> {
            for attempt in 0..OPEN_TRIES {
                // SAFETY: a null owner associates the clipboard with this task; closed in Drop.
                if unsafe { OpenClipboard(std::ptr::null_mut()) } != 0 {
                    return Some(Self);
                }
                if attempt + 1 < OPEN_TRIES {
                    std::thread::sleep(OPEN_WAIT);
                }
            }
            None
        }
    }

    impl Drop for Open {
        fn drop(&mut self) {
            // SAFETY: opened in `Open::new`.
            unsafe { CloseClipboard() };
        }
    }

    fn format(name: &str) -> u32 {
        let name = wide(name);
        // SAFETY: NUL-terminated name; returns 0 on failure, which no clipboard holds.
        unsafe { RegisterClipboardFormatW(name.as_ptr()) }
    }

    fn available(format: u32) -> bool {
        // SAFETY: plain query.
        format != 0 && unsafe { IsClipboardFormatAvailable(format) } != 0
    }

    /// Password managers mark what they copy so Windows keeps it out of clipboard history:
    /// https://learn.microsoft.com/windows/win32/dataxchg/clipboard-formats#cloud-clipboard-and-clipboard-history-formats
    fn is_private() -> bool {
        if available(format("ExcludeClipboardContentFromMonitorProcessing")) {
            return true;
        }
        let history = format("CanIncludeInClipboardHistory");
        available(history) && read_bytes(history).is_some_and(|bytes| bytes.iter().all(|&b| b == 0))
    }

    /// The data of `format` as bytes, read under the global lock. The clipboard must be open.
    fn read_bytes(format: u32) -> Option<Vec<u8>> {
        // SAFETY: the clipboard is open; the handle belongs to the clipboard and isn't freed.
        let handle = unsafe { GetClipboardData(format) };
        if handle.is_null() {
            return None;
        }
        // SAFETY: a clipboard handle is an HGLOBAL; unlocked below.
        let data = unsafe { GlobalLock(handle) };
        if data.is_null() {
            return None;
        }
        // SAFETY: the locked block has GlobalSize bytes.
        let bytes =
            unsafe { std::slice::from_raw_parts(data.cast::<u8>(), GlobalSize(handle)).to_vec() };
        // SAFETY: locked above.
        unsafe { GlobalUnlock(handle) };
        Some(bytes)
    }

    /// The text, reading at most enough UTF-16 units to fill `max_bytes` of UTF-8.
    fn read_text(max_bytes: usize) -> Option<(String, bool)> {
        // SAFETY: as in read_bytes, but reads only the units needed, not the whole block.
        let handle = unsafe { GetClipboardData(CF_UNICODETEXT) };
        if handle.is_null() {
            return None;
        }
        // SAFETY: a clipboard handle is an HGLOBAL; unlocked below.
        let data = unsafe { GlobalLock(handle) }.cast::<u16>();
        if data.is_null() {
            return None;
        }
        // SAFETY: the block has GlobalSize bytes; we stay within it and stop at the NUL.
        let units = unsafe {
            let capacity = GlobalSize(handle) / 2;
            // Every UTF-16 unit is at least one byte of UTF-8, so this many is always enough.
            let wanted = capacity.min(max_bytes + 1);
            let slice = std::slice::from_raw_parts(data, wanted);
            let len = slice.iter().position(|&unit| unit == 0).unwrap_or(wanted);
            let longer = len == wanted && wanted < capacity && *data.add(wanted) != 0;
            (slice[..len].to_vec(), longer)
        };
        // SAFETY: locked above.
        unsafe { GlobalUnlock(handle) };
        let (mut units, longer) = units;
        // A pair split by the limit would read as a replacement character.
        if longer
            && units
                .last()
                .is_some_and(|&unit| (0xD800..0xDC00).contains(&unit))
        {
            units.pop();
        }
        let (text, cut) = cut_text(&String::from_utf16_lossy(&units), max_bytes);
        Some((text, cut || longer))
    }

    pub fn read(max_bytes: usize) -> ClipboardRead {
        let none = |reason| ClipboardRead::None { none: reason };
        let Some(_open) = Open::new() else {
            return none(NoText::Busy);
        };
        if is_private() {
            return none(NoText::Private);
        }
        if !available(CF_UNICODETEXT) {
            // SAFETY: plain query on the open clipboard.
            let formats = unsafe { CountClipboardFormats() };
            return none(if formats == 0 {
                NoText::Empty
            } else {
                NoText::NotText
            });
        }
        match read_text(max_bytes) {
            Some((text, cut)) if !text.trim().is_empty() => ClipboardRead::Text { text, cut },
            Some(_) => none(NoText::Empty),
            None => none(NoText::Busy),
        }
    }
}

/// Copies `text` as private: kept out of Windows' clipboard history and cloud clipboard, as
/// password managers do (ADR-0036: the recovery key, and pairing codes that carry it). False when
/// the clipboard couldn't be written.
pub fn write_private_text(text: &str) -> bool {
    write_private(text)
}

#[cfg(windows)]
fn write_private(text: &str) -> bool {
    let written = win_write::write(text);
    if written {
        win_write::clear_later();
    }
    written
}

#[cfg(not(windows))]
fn write_private(_text: &str) -> bool {
    false
}

#[cfg(windows)]
mod win_write {
    use std::time::Duration;
    use windows_sys::Win32::Foundation::GlobalFree;

    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, GetClipboardSequenceNumber, OpenClipboard,
        RegisterClipboardFormatW, SetClipboardData,
    };
    use windows_sys::Win32::System::Memory::{
        GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE,
    };

    const CF_UNICODETEXT: u32 = 13;
    const OPEN_TRIES: u32 = 5;
    const OPEN_WAIT: Duration = Duration::from_millis(20);

    struct Open;

    impl Open {
        fn new() -> Option<Self> {
            for attempt in 0..OPEN_TRIES {
                // SAFETY: a null owner associates the clipboard with this task; closed in Drop.
                if unsafe { OpenClipboard(std::ptr::null_mut()) } != 0 {
                    return Some(Self);
                }
                if attempt + 1 < OPEN_TRIES {
                    std::thread::sleep(OPEN_WAIT);
                }
            }
            None
        }
    }

    impl Drop for Open {
        fn drop(&mut self) {
            // SAFETY: opened in `Open::new`.
            unsafe { CloseClipboard() };
        }
    }

    fn format(name: &str) -> u32 {
        let name: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
        // SAFETY: NUL-terminated name.
        unsafe { RegisterClipboardFormatW(name.as_ptr()) }
    }

    /// Puts `bytes` on the open clipboard as `format`. The clipboard owns the block once set.
    fn set(format: u32, bytes: &[u8]) -> bool {
        if format == 0 {
            return false;
        }
        // SAFETY: a movable block of the right size, filled under its lock, then handed over;
        // freed here only if the clipboard didn't take it.
        unsafe {
            let handle = GlobalAlloc(GMEM_MOVEABLE, bytes.len().max(1));
            if handle.is_null() {
                return false;
            }
            let data = GlobalLock(handle);
            if data.is_null() {
                GlobalFree(handle);
                return false;
            }
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), data.cast::<u8>(), bytes.len());
            GlobalUnlock(handle);
            if SetClipboardData(format, handle).is_null() {
                GlobalFree(handle);
                return false;
            }
        }
        true
    }

    /// How long a private copy stays: enough to paste it, not long enough to be forgotten there.
    const KEEP_FOR: Duration = Duration::from_secs(60);

    /// Empties the clipboard after `KEEP_FOR` if it still holds what was just copied: any app
    /// can read the clipboard, and the recovery key shouldn't sit there (Day 16 security review).
    /// Something copied since changes the sequence number, and is left alone.
    pub fn clear_later() {
        // SAFETY: no arguments; reads a counter.
        let copied = unsafe { GetClipboardSequenceNumber() };
        std::thread::spawn(move || {
            std::thread::sleep(KEEP_FOR);
            // SAFETY: as above.
            if unsafe { GetClipboardSequenceNumber() } != copied {
                return;
            }
            if let Some(_open) = Open::new() {
                // SAFETY: the clipboard is open.
                unsafe { EmptyClipboard() };
            }
        });
    }

    pub fn write(text: &str) -> bool {
        let Some(_open) = Open::new() else {
            return false;
        };
        // SAFETY: the clipboard is open.
        if unsafe { EmptyClipboard() } == 0 {
            return false;
        }
        let units: Vec<u8> = text
            .encode_utf16()
            .chain(std::iter::once(0))
            .flat_map(u16::to_le_bytes)
            .collect();
        let zero = 0u32.to_le_bytes();
        // https://learn.microsoft.com/windows/win32/dataxchg/clipboard-formats#cloud-clipboard-and-clipboard-history-formats
        // The markers first: history reads the clipboard when it closes, so the order inside
        // doesn't matter to Windows, but a failure must leave nothing behind.
        let private = set(
            format("ExcludeClipboardContentFromMonitorProcessing"),
            &zero,
        ) && set(format("CanIncludeInClipboardHistory"), &zero)
            && set(format("CanUploadToCloudClipboard"), &zero);
        if private && set(CF_UNICODETEXT, &units) {
            return true;
        }
        // SAFETY: still open; nothing half-written stays on the clipboard.
        unsafe { EmptyClipboard() };
        false
    }
}
