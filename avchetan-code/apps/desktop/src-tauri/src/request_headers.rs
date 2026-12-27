//! The headers of a request the webview makes (`commands/http.rs`).

use reqwest::header::{HeaderMap, HeaderName, HeaderValue, USER_AGENT};

/// Headers the request itself decides. No `Origin`: Ollama refuses the app's
/// (`http://tauri.localhost`) with 403.
const DROPPED_HEADERS: [&str; 4] = ["origin", "host", "content-length", "connection"];

/// For the daily check for a new version (`allow_list::is_update_check`) this adds the user agent
/// GitHub insists on: the webview drops one set in TypeScript. Only there, so no hub or AI service
/// is told which app is calling.
pub fn headers_of(pairs: Vec<(String, String)>, update_check: bool) -> HeaderMap {
    let mut headers = HeaderMap::new();
    for (name, value) in pairs {
        if DROPPED_HEADERS.contains(&name.to_ascii_lowercase().as_str()) {
            continue;
        }
        if let (Ok(name), Ok(value)) = (
            HeaderName::from_bytes(name.as_bytes()),
            HeaderValue::from_str(&value),
        ) {
            headers.append(name, value);
        }
    }
    if update_check {
        headers.insert(USER_AGENT, HeaderValue::from_static("Avchetan"));
    }
    headers
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pairs() -> Vec<(String, String)> {
        [("accept", "a/b"), ("Origin", "http://tauri.localhost")]
            .map(|(name, value)| (name.to_owned(), value.to_owned()))
            .to_vec()
    }

    #[test]
    fn leaves_out_headers_the_request_decides() {
        let headers = headers_of(
            vec![
                ("Origin".into(), "http://tauri.localhost".into()),
                ("content-type".into(), "application/json".into()),
                ("Host".into(), "elsewhere.example".into()),
            ],
            false,
        );

        assert_eq!(headers.len(), 1);
        assert_eq!(headers["content-type"], "application/json");
    }

    #[test]
    fn drops_the_origin_and_names_the_app_only_to_the_update_check() {
        let usual = headers_of(pairs(), false);
        assert_eq!(usual.len(), 1);
        assert!(usual.contains_key("accept"));
        assert_eq!(headers_of(pairs(), true)[USER_AGENT], "Avchetan");
    }
}
