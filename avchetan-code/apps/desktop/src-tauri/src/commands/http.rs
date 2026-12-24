//! Every request the webview makes (security spec §7). Rust checks the address, and every
//! redirect, against the addresses the person saved (`allow_list.rs`); anything else is refused
//! with `address_not_allowed` and logged by host only. Replaces the HTTP plugin, whose
//! permission could only name fixed hosts and so allowed any `https://` site and any local port.
//!
//! The TS side (src/native/http.ts) sends the body raw with the method, address and headers in
//! one header, then reads the reply body a chunk at a time, so streamed answers (Ask, a model's
//! reply) arrive as they come.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::redirect::Policy;
use reqwest::{Method, Url};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value as Json;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, Runtime, State, Webview};

use crate::allow_list::{allowed_origins, reached_before_saved, ForNow, Origin, Sources};
use crate::commands::db::DbState;
use crate::commands::hub::HubState;
use crate::error::{CommandError, CommandResult};

/// The header that carries a request's method, address and headers; the body travels raw.
const META_HEADER: &str = "x-avchetan-fetch";
const MAX_REDIRECTS: usize = 5;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
/// Silence this long ends a reply. Long enough for Ollama to load a model before its first word.
const READ_TIMEOUT: Duration = Duration::from_secs(300);
/// Headers the request itself decides. No `Origin`: Ollama refuses the app's
/// (`http://tauri.localhost`) with 403.
const DROPPED_HEADERS: [&str; 4] = ["origin", "host", "content-length", "connection"];

#[derive(Default)]
pub struct HttpState {
    /// A connection of its own for reading the saved addresses, opened on first use.
    reader: Arc<Mutex<Option<Connection>>>,
    for_now: Mutex<ForNow>,
    /// Replies whose bodies the webview is reading, by window and request.
    replies: Mutex<HashMap<String, reqwest::Response>>,
    /// Requests the webview gave up on before their reply came.
    cancelled: Mutex<HashSet<String>>,
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FetchMeta {
    id: u32,
    method: String,
    url: String,
    headers: Vec<(String, String)>,
    /// From a screen that reaches an address before it is saved: pairing, or testing an AI
    /// service. Allows that address for a while (`allow_list::FOR_NOW`).
    #[serde(default)]
    allow_for_now: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchHead {
    status: u16,
    status_text: String,
    url: String,
    headers: Vec<(String, String)>,
}

fn not_allowed(origin: Option<&Origin>) -> CommandError {
    let host = origin.map_or("(not http)", Origin::host);
    log::warn!("refused a request to an address not saved: {host}");
    CommandError::new(
        "address_not_allowed",
        "This PC only connects to the hub and AI services you set up",
    )
}

fn invalid(message: &str) -> CommandError {
    CommandError::new("invalid_input", message)
}

/// The request body. Tauri sends it as bytes, but once its IPC channel fails in a window it uses
/// postMessage until the app restarts, and the bytes come as a JSON array of numbers. Anything else
/// is refused: sent empty, a sealed request reaches the hub unreadable ("pair again").
fn body_of(body: &InvokeBody) -> CommandResult<Vec<u8>> {
    match body {
        InvokeBody::Raw(bytes) => Ok(bytes.clone()),
        InvokeBody::Json(value) => {
            serde_json::from_value(value.clone()).map_err(|_| invalid("bad request body"))
        }
    }
}

fn reply_key<R: Runtime>(webview: &Webview<R>, id: u32) -> String {
    format!("{}:{id}", webview.label())
}

/// A setting or sync state value as stored (JSON text); `None` if missing or unreadable.
fn stored_json(connection: &Connection, table: &str, key: &str) -> Option<Json> {
    let sql = format!("select value from {table} where key = ?1");
    let text: Option<String> = connection
        .query_row(&sql, [key], |row| row.get(0))
        .optional()
        .ok()
        .flatten();
    serde_json::from_str(&text?).ok()
}

/// `open` opens the database (with its key) the first time; waits while it is being prepared.
fn read_sources(
    reader: &Mutex<Option<Connection>>,
    open: impl FnOnce() -> CommandResult<Connection>,
    hub_port: Option<u16>,
) -> Sources {
    let mut reader = locked(reader);
    if reader.is_none() {
        match open() {
            Ok(connection) => *reader = Some(connection),
            Err(error) => log::warn!("could not read the saved addresses: {}", error.code),
        }
    }
    let Some(connection) = reader.as_ref() else {
        return Sources {
            hub_port,
            ..Sources::default()
        };
    };
    Sources {
        server_urls: stored_json(connection, "settings", "sync.serverUrls"),
        learned_urls: stored_json(connection, "sync_state", "learned_urls"),
        model_slots: stored_json(connection, "settings", "llm.slots"),
        hub_port,
    }
}

/// What may be reached now: built from the database on every request, so a saved or removed
/// address counts at once.
async fn current_origins<R: Runtime>(app: &AppHandle<R>) -> CommandResult<Arc<HashSet<Origin>>> {
    let state = app.state::<HttpState>();
    let reader = Arc::clone(&state.reader);
    let hub_port = app.state::<HubState>().serving_port();
    let app = app.clone();
    let sources = tauri::async_runtime::spawn_blocking(move || {
        read_sources(&reader, || app.state::<DbState>().open(), hub_port)
    })
    .await
    .map_err(|_| CommandError::new("http_failed", "could not read the saved addresses"))?;
    let mut origins = allowed_origins(&sources);
    origins.extend(locked(&state.for_now).current(Instant::now()));
    Ok(Arc::new(origins))
}

fn headers_of(pairs: Vec<(String, String)>) -> HeaderMap {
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
    headers
}

fn client(origins: Arc<HashSet<Origin>>) -> CommandResult<reqwest::Client> {
    let policy = Policy::custom(move |attempt| {
        if attempt.previous().len() >= MAX_REDIRECTS {
            return attempt.error("too many redirects");
        }
        let origin = Origin::of(attempt.url());
        match origin {
            Some(origin) if origins.contains(&origin) => attempt.follow(),
            other => {
                // The error below says why; this logs where it tried to go.
                let _ = not_allowed(other.as_ref());
                attempt.error("redirect to an address not saved")
            }
        }
    });
    reqwest::Client::builder()
        .redirect(policy)
        .connect_timeout(CONNECT_TIMEOUT)
        .read_timeout(READ_TIMEOUT)
        .build()
        .map_err(|error| CommandError::new("http_failed", error.to_string()))
}

fn failed(error: &reqwest::Error) -> CommandError {
    if error.is_redirect() {
        return CommandError::new(
            "address_not_allowed",
            "This PC only connects to the hub and AI services you set up",
        );
    }
    // Without the address: it can hold a hub's address, which is kept out of errors.
    let reason = if error.is_timeout() {
        "timed out"
    } else if error.is_connect() {
        "could not connect"
    } else {
        "request failed"
    };
    CommandError::new("http_failed", reason)
}

/// Sends one request and returns its status and headers; the body is read with
/// `http_read_body`. The body comes raw; the rest in the `x-avchetan-fetch` header.
#[tauri::command]
pub async fn http_fetch<R: Runtime>(
    app: AppHandle<R>,
    webview: Webview<R>,
    request: Request<'_>,
) -> CommandResult<FetchHead> {
    let meta = request
        .headers()
        .get(META_HEADER)
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| invalid("no request details"))?;
    let meta: FetchMeta = serde_json::from_str(meta).map_err(|_| invalid("bad request details"))?;
    let body = body_of(request.body())?;
    let url = Url::parse(&meta.url).map_err(|_| invalid("not an address"))?;
    let origin = Origin::of(&url).ok_or_else(|| not_allowed(None))?;
    // Only the main window's pairing screens, and only for pairing's own paths, so a script in the
    // webview can't widen the list to send data elsewhere (Day 16 security review).
    if meta.allow_for_now && webview.label() == "main" && reached_before_saved(url.path()) {
        log::debug!("allowed for now: {}", origin.host());
        locked(&app.state::<HttpState>().for_now).allow(origin.clone(), Instant::now());
    }
    let origins = current_origins(&app).await?;
    if !origins.contains(&origin) {
        return Err(not_allowed(Some(&origin)));
    }
    let method = Method::from_bytes(meta.method.as_bytes()).map_err(|_| invalid("bad method"))?;
    let mut outgoing = client(origins)?
        .request(method, url)
        .headers(headers_of(meta.headers));
    if !body.is_empty() {
        outgoing = outgoing.body(body);
    }
    let reply = outgoing.send().await.map_err(|error| failed(&error))?;

    let key = reply_key(&webview, meta.id);
    let state = app.state::<HttpState>();
    if locked(&state.cancelled).remove(&key) {
        return Err(CommandError::new("http_cancelled", "cancelled"));
    }
    let head = FetchHead {
        status: reply.status().as_u16(),
        status_text: reply.status().canonical_reason().unwrap_or("").to_owned(),
        url: reply.url().to_string(),
        headers: reply
            .headers()
            .iter()
            .map(|(name, value)| {
                let value = String::from_utf8_lossy(value.as_bytes()).into_owned();
                (name.as_str().to_owned(), value)
            })
            .collect(),
    };
    locked(&state.replies).insert(key, reply);
    Ok(head)
}

/// The next piece of a reply's body, with one byte after it: 1 when the body has ended.
#[tauri::command]
pub async fn http_read_body<R: Runtime>(
    app: AppHandle<R>,
    webview: Webview<R>,
    id: u32,
) -> CommandResult<Response> {
    let key = reply_key(&webview, id);
    let state = app.state::<HttpState>();
    let mut reply = locked(&state.replies)
        .remove(&key)
        .ok_or_else(|| CommandError::new("http_cancelled", "no such reply"))?;
    match reply.chunk().await.map_err(|error| failed(&error))? {
        Some(chunk) => {
            let mut bytes = chunk.to_vec();
            bytes.push(0);
            // Put back unless the webview gave up on it meanwhile.
            if !locked(&state.cancelled).remove(&key) {
                locked(&state.replies).insert(key, reply);
            }
            Ok(Response::new(bytes))
        }
        None => Ok(Response::new(vec![1])),
    }
}

/// The webview gave up on a request (its `AbortSignal`), or stopped reading a reply.
#[tauri::command]
pub fn http_cancel<R: Runtime>(webview: Webview<R>, state: State<'_, HttpState>, id: u32) {
    let key = reply_key(&webview, id);
    if locked(&state.replies).remove(&key).is_none() {
        // Still waiting for its reply, or reading a piece of it: dropped when that comes.
        locked(&state.cancelled).insert(key);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_saved_addresses_as_the_app_stores_them() {
        let connection = Connection::open_in_memory().unwrap();
        connection
            .execute_batch(
                r#"create table settings (key text primary key, value text not null, updated_at text not null);
                   create table sync_state (key text primary key, value text not null);
                   insert into settings values ('sync.serverUrls', '["http://192.168.1.20:8787"]', '2026-12-04T10:00:00.000Z');
                   insert into settings values ('llm.slots', '{"extraction":{"provider":"groq","model":"m"},"fallbacks":{"extraction":[]}}', '2026-12-04T10:00:00.000Z');
                   insert into sync_state values ('learned_urls', '{"at":"2026-12-04T10:00:00.000Z","urls":["http://10.0.0.5:8787"]}');"#,
            )
            .unwrap();
        let reader = Mutex::new(Some(connection));

        let origins = allowed_origins(&read_sources(
            &reader,
            || unreachable!("already open"),
            Some(8787),
        ));

        for url in [
            "http://192.168.1.20:8787/v2/health",
            "http://10.0.0.5:8787/v2/health",
            "https://api.groq.com/openai/v1/models",
            "http://127.0.0.1:8787/v2/health",
        ] {
            assert!(origins.contains(&Origin::parse(url).unwrap()), "{url}");
        }
        assert!(!origins.contains(&Origin::parse("https://api.openai.com").unwrap()));
    }

    #[test]
    fn leaves_out_headers_the_request_decides() {
        let headers = headers_of(vec![
            ("Origin".into(), "http://tauri.localhost".into()),
            ("content-type".into(), "application/json".into()),
            ("Host".into(), "elsewhere.example".into()),
        ]);

        assert_eq!(headers.len(), 1);
        assert_eq!(headers["content-type"], "application/json");
    }

    #[test]
    fn reads_the_body_from_either_ipc_channel() {
        let raw = InvokeBody::Raw(vec![2, 0, 255]);
        let posted = InvokeBody::Json(serde_json::json!([2, 0, 255]));

        assert_eq!(body_of(&raw).unwrap(), vec![2, 0, 255]);
        assert_eq!(body_of(&posted).unwrap(), vec![2, 0, 255]);
        assert_eq!(
            body_of(&InvokeBody::Json(serde_json::json!([]))).unwrap(),
            Vec::<u8>::new()
        );
    }

    #[test]
    fn refuses_a_body_that_is_not_bytes() {
        for value in [
            serde_json::json!({ "a": 1 }),
            serde_json::json!([256]),
            serde_json::json!(null),
        ] {
            assert!(body_of(&InvokeBody::Json(value)).is_err());
        }
    }
}
