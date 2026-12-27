//! The addresses the webview may reach (security spec §7): the hub addresses this PC saved or
//! learned, the AI services it set up, local Ollama, and the hub this app runs. Pure: the
//! command in `commands/http.rs` reads the sources from the database and checks each request
//! and each redirect against the result.

use std::collections::HashSet;
use std::time::{Duration, Instant};

use reqwest::Url;
use serde_json::Value as Json;

/// Where a request goes, as far as the list is concerned: scheme, host and port.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Origin {
    scheme: String,
    host: String,
    port: u16,
}

impl Origin {
    /// Only `http` and `https`; `None` for anything else, which is never allowed.
    pub fn of(url: &Url) -> Option<Self> {
        let scheme = url.scheme();
        if scheme != "http" && scheme != "https" {
            return None;
        }
        Some(Self {
            scheme: scheme.to_owned(),
            host: url.host_str()?.to_ascii_lowercase(),
            port: url.port_or_known_default()?,
        })
    }

    pub fn parse(text: &str) -> Option<Self> {
        Url::parse(text).ok().as_ref().and_then(Self::of)
    }

    /// For the log: the host only, never the path or query (security spec §7).
    pub fn host(&self) -> &str {
        &self.host
    }

    /// Link-local addresses and cloud metadata hosts, never reached even if saved: nothing
    /// Avchetan talks to lives there, and they answer with a machine's credentials (Day 16).
    pub fn never_reached(&self) -> bool {
        let host = self.host.trim_start_matches('[').trim_end_matches(']');
        if let Ok(ip) = host.parse::<std::net::IpAddr>() {
            return match ip {
                std::net::IpAddr::V4(v4) => v4.is_link_local(),
                std::net::IpAddr::V6(v6) => {
                    (v6.segments()[0] & 0xffc0) == 0xfe80
                        || v6.to_ipv4_mapped().is_some_and(|v4| v4.is_link_local())
                }
            };
        }
        matches!(host, "metadata" | "metadata.google.internal")
    }
}

/// The only paths an address not saved yet may be reached on: pairing checks the hub, then pairs
/// (Day 16 security review). Everything else waits until the address is saved.
pub fn reached_before_saved(path: &str) -> bool {
    matches!(path, "/v2/health" | "/v2/pair")
}

/// The daily check for a new version: this one address, read only, and nothing else on that host,
/// where anyone can post. Keep in step with packages/core/src/updates/new-version.ts.
const LATEST_RELEASE: &str =
    "https://api.github.com/repos/tulsiram-sunrise/avchetan/releases/latest";

pub fn is_update_check(method: &str, url: &Url) -> bool {
    method == "GET" && url.as_str() == LATEST_RELEASE
}

/// At most this many addresses are allowed for now at once.
const FOR_NOW_MAX: usize = 2;

/// Ollama on this PC, where the app looks for it without an address being typed.
const LOCAL_OLLAMA: [&str; 2] = ["http://localhost:11434", "http://127.0.0.1:11434"];

/// The fixed address of each AI service that has one; the others are typed in (`baseUrl`).
/// Keep in step with the adapters in packages/core/src/providers/adapters.
const PROVIDER_HOSTS: [(&str, &str); 4] = [
    ("groq", "https://api.groq.com"),
    ("google", "https://generativelanguage.googleapis.com"),
    ("openai", "https://api.openai.com"),
    ("anthropic", "https://api.anthropic.com"),
];

/// What the list is built from, as stored (settings and sync state are JSON text).
#[derive(Default)]
pub struct Sources {
    /// `settings['sync.serverUrls']`: an array of addresses.
    pub server_urls: Option<Json>,
    /// `sync_state['learned_urls']`: `{ at, urls }`, what the hub last said about where it is.
    pub learned_urls: Option<Json>,
    /// `settings['llm.slots']`: `{ extraction?, analysis?, fallbacks: { extraction: [] } }`.
    pub model_slots: Option<Json>,
    /// The port of the hub this app runs, reached on this PC's loopback address.
    pub hub_port: Option<u16>,
}

fn strings(value: Option<&Json>) -> impl Iterator<Item = &str> {
    value
        .and_then(Json::as_array)
        .into_iter()
        .flatten()
        .filter_map(Json::as_str)
}

fn model_origins(slots: &Json) -> Vec<Origin> {
    let fallbacks = slots
        .pointer("/fallbacks/extraction")
        .and_then(Json::as_array)
        .into_iter()
        .flatten();
    let configs = [slots.get("extraction"), slots.get("analysis")]
        .into_iter()
        .flatten()
        .chain(fallbacks);
    configs
        .filter_map(|config| {
            if let Some(base) = config.get("baseUrl").and_then(Json::as_str) {
                return Origin::parse(base);
            }
            let provider = config.get("provider").and_then(Json::as_str)?;
            let (_, host) = PROVIDER_HOSTS.iter().find(|(name, _)| *name == provider)?;
            Origin::parse(host)
        })
        .collect()
}

/// Every origin the sources allow. Values that don't read as expected add nothing.
pub fn allowed_origins(sources: &Sources) -> HashSet<Origin> {
    let saved = strings(sources.server_urls.as_ref());
    let learned = strings(sources.learned_urls.as_ref().and_then(|l| l.get("urls")));
    let mut origins: HashSet<Origin> = saved
        .chain(learned)
        .chain(LOCAL_OLLAMA)
        .filter_map(Origin::parse)
        .collect();
    if let Some(slots) = &sources.model_slots {
        origins.extend(model_origins(slots));
    }
    if let Some(port) = sources.hub_port {
        for host in ["127.0.0.1", "localhost"] {
            origins.extend(Origin::parse(&format!("http://{host}:{port}")));
        }
    }
    origins.retain(|origin| !origin.never_reached());
    origins
}

/// How long an address a screen is using stays allowed: pairing or testing an AI service
/// reaches it before it is saved.
pub const FOR_NOW: Duration = Duration::from_secs(10 * 60);

/// Addresses allowed for a while, not saved anywhere.
#[derive(Default)]
pub struct ForNow {
    entries: Vec<(Origin, Instant)>,
}

impl ForNow {
    pub fn allow(&mut self, origin: Origin, now: Instant) {
        if origin.never_reached() {
            return;
        }
        self.entries
            .retain(|(kept, until)| *until > now && *kept != origin);
        self.entries.push((origin, now + FOR_NOW));
        if self.entries.len() > FOR_NOW_MAX {
            self.entries.remove(0);
        }
    }

    pub fn current(&mut self, now: Instant) -> impl Iterator<Item = Origin> + '_ {
        self.entries.retain(|(_, until)| *until > now);
        self.entries.iter().map(|(origin, _)| origin.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn allows(sources: &Sources, url: &str) -> bool {
        let origin = Origin::parse(url).expect("a valid address");
        allowed_origins(sources).contains(&origin)
    }

    #[test]
    fn allows_a_saved_or_learned_hub_and_nothing_else_on_it() {
        let sources = Sources {
            server_urls: Some(json!([
                "http://192.168.1.20:8787",
                "https://hub.example.net"
            ])),
            learned_urls: Some(
                json!({ "at": "2026-12-04T10:00:00.000Z", "urls": ["http://10.0.0.5:8787"] }),
            ),
            ..Sources::default()
        };

        assert!(allows(&sources, "http://192.168.1.20:8787/v2/sync/push"));
        assert!(allows(&sources, "https://hub.example.net/v2/health"));
        assert!(allows(&sources, "http://10.0.0.5:8787/v2/health"));
        assert!(!allows(&sources, "http://192.168.1.20:9999/v2/health"));
        assert!(!allows(&sources, "https://192.168.1.20:8787/v2/health"));
        assert!(!allows(
            &sources,
            "https://hub.example.net.evil.example/v2/health"
        ));
    }

    #[test]
    fn allows_the_ai_services_set_up_and_local_ollama() {
        let sources = Sources {
            model_slots: Some(json!({
                "extraction": { "provider": "groq", "model": "a-model" },
                "analysis": { "provider": "openai_compatible", "model": "m", "baseUrl": "https://llm.example.org/v1" },
                "fallbacks": { "extraction": [{ "provider": "ollama", "model": "m", "baseUrl": "http://192.168.1.30:11434/v1" }] }
            })),
            ..Sources::default()
        };

        assert!(allows(
            &sources,
            "https://api.groq.com/openai/v1/chat/completions"
        ));
        assert!(allows(
            &sources,
            "https://llm.example.org/v1/chat/completions"
        ));
        assert!(allows(&sources, "http://192.168.1.30:11434/api/tags"));
        assert!(allows(&sources, "http://localhost:11434/api/tags"));
        assert!(allows(&sources, "http://127.0.0.1:11434/v1/models"));
        assert!(!allows(&sources, "https://api.openai.com/v1/models"));
    }

    #[test]
    fn refuses_a_host_nothing_names() {
        let sources = Sources {
            hub_port: Some(8787),
            ..Sources::default()
        };

        assert!(allows(&sources, "http://127.0.0.1:8787/v2/health"));
        assert!(allows(&sources, "http://localhost:8787/v2/health"));
        assert!(!allows(&sources, "https://attacker.example/collect"));
        assert!(!allows(&sources, "http://127.0.0.1:5432/"));
        assert!(Origin::parse("file:///C:/Windows/win.ini").is_none());
    }

    #[test]
    fn ignores_values_that_do_not_read() {
        let sources = Sources {
            server_urls: Some(json!("not a list")),
            learned_urls: Some(json!({ "urls": [42, "not an address"] })),
            model_slots: Some(json!({ "extraction": { "provider": "someday" } })),
            hub_port: None,
        };

        let origins = allowed_origins(&sources);
        assert_eq!(origins.len(), LOCAL_OLLAMA.len());
    }

    #[test]
    fn never_reaches_link_local_or_metadata_addresses_even_saved() {
        let sources = Sources {
            server_urls: Some(json!([
                "http://169.254.169.254",
                "http://[fe80::1]:8787",
                "http://metadata.google.internal",
                "http://192.168.1.20:8787"
            ])),
            ..Sources::default()
        };
        assert!(!allows(&sources, "http://169.254.169.254"));
        assert!(!allows(&sources, "http://[fe80::1]:8787"));
        assert!(!allows(&sources, "http://metadata.google.internal"));
        assert!(allows(&sources, "http://192.168.1.20:8787"));
    }

    #[test]
    fn allows_at_most_two_addresses_for_now_and_never_a_link_local_one() {
        let start = Instant::now();
        let mut for_now = ForNow::default();
        for url in [
            "https://a.example",
            "https://b.example",
            "https://c.example",
        ] {
            for_now.allow(Origin::parse(url).expect("an address"), start);
        }
        for_now.allow(
            Origin::parse("http://169.254.169.254").expect("an address"),
            start,
        );
        let hosts: Vec<String> = for_now
            .current(start)
            .map(|origin| origin.host().to_owned())
            .collect();
        assert_eq!(hosts, ["b.example", "c.example"]);
        assert!(reached_before_saved("/v2/pair"));
        assert!(!reached_before_saved("/v2/sync/pull"));
        assert!(!reached_before_saved("/v1/chat/completions"));
    }

    #[test]
    fn allows_only_the_update_check_on_github() {
        let check = |method: &str, url: &str| {
            is_update_check(method, &Url::parse(url).expect("a valid address"))
        };
        assert!(check("GET", LATEST_RELEASE));
        assert!(!check("POST", LATEST_RELEASE));
        assert!(!check("GET", &format!("{LATEST_RELEASE}?q=made-up")));
        assert!(!check("GET", "https://api.github.com/gists"));
        assert!(!allows(&Sources::default(), LATEST_RELEASE));
    }

    #[test]
    fn keeps_an_address_for_now_only_for_a_while() {
        let start = Instant::now();
        let mut for_now = ForNow::default();
        let origin = Origin::parse("http://192.168.1.40:8787").expect("a valid address");
        for_now.allow(origin.clone(), start);

        assert_eq!(
            for_now.current(start + FOR_NOW / 2).collect::<Vec<_>>(),
            vec![origin]
        );
        assert_eq!(for_now.current(start + FOR_NOW).count(), 0);
    }
}
