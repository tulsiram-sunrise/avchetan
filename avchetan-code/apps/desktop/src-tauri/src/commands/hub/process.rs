//! Runs the hub program: starts it, reads its output, restarts it after a crash, stops it.

use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read, Write};
use std::process::{Child, ChildStdin};
use std::thread;
use std::time::{Duration, Instant};

use super::encryption::{data_line, DataState};
use super::program::spawn;
use super::{HubState, Phase};

const LOG_LINES: usize = 200;
const HUB_STOPPED: &str = "[desktop] hub stopped";
/// Starting again can't help: the hub needs its key, which only the user can bring.
const KEY_FAILURES: [&str; 2] = ["hub_data_needs_recovery_key", "hub_data_key_invalid"];
/// The hub writes this line once it listens (`HUB_READY_LINE` in apps/server/src/hub-input.ts).
const HUB_READY_LINE: &str = "avchetan-hub ready";
const STOP_WAIT: Duration = Duration::from_secs(10);
const WATCH_EVERY: Duration = Duration::from_millis(300);
/// A crash this soon after starting counts towards giving up.
const QUICK_CRASH: Duration = Duration::from_secs(60);
const MAX_QUICK_CRASHES: u32 = 5;

impl HubState {
    pub(super) fn start(&self, restarting: bool) {
        let (generation, config) = {
            let mut inner = self.lock();
            inner.generation += 1;
            if !restarting {
                inner.restarts = 0;
                inner.quick_crashes = 0;
            }
            inner.error = None;
            inner.data_state = None;
            inner.phase = Phase::Starting;
            (inner.generation, inner.config.clone())
        };
        // Reading the keychain and starting a program take a while: not under the lock, so the
        // status and the log readers never wait on them.
        let spawned = spawn(&self.dir, &config);
        let mut inner = self.lock();
        if inner.generation != generation {
            // Stopped or started again meanwhile: this process isn't wanted.
            if let Ok(child) = spawned {
                stop_child(child);
            }
            return;
        }
        match spawned {
            Ok(mut child) => {
                inner.stdin = child.stdin.take();
                if crate::detailed_log::is_on() {
                    tell_log_level(&mut inner.stdin, true);
                }
                // Output that isn't a logger line (a crash's stack) comes on stderr: a warning.
                let streams = [
                    (
                        child
                            .stdout
                            .take()
                            .map(|s| Box::new(s) as Box<dyn Read + Send>),
                        log::Level::Info,
                    ),
                    (
                        child
                            .stderr
                            .take()
                            .map(|s| Box::new(s) as Box<dyn Read + Send>),
                        log::Level::Warn,
                    ),
                ];
                for (stream, other_output) in streams {
                    let Some(stream) = stream else { continue };
                    let state = self.clone();
                    thread::spawn(move || state.read_logs(stream, other_output, generation));
                }
                inner.child = Some(child);
                inner.started_at = Some(Instant::now());
                let state = self.clone();
                thread::spawn(move || state.watch(generation));
            }
            Err(error) => {
                inner.phase = Phase::Failed;
                inner.error = Some(error.code);
                push_log(&mut inner.logs, format!("[desktop] {}", error.message));
            }
        }
    }

    /// Tells a running hub that the log turned detailed or back (`apps/server/src/hub-input.ts`).
    pub fn set_detailed_log(&self, detailed: bool) {
        tell_log_level(&mut self.lock().stdin, detailed);
    }

    fn read_logs(&self, stream: Box<dyn Read + Send>, other_output: log::Level, generation: u64) {
        let home = home_dir();
        for line in BufReader::new(stream).lines() {
            let Ok(line) = line else { break };
            let line = without_home(&line, home.as_deref());
            let mut inner = self.lock();
            if inner.generation != generation {
                break;
            }
            if line.trim() == HUB_READY_LINE {
                if inner.phase == Phase::Starting {
                    inner.mark_running(&self.dir);
                }
                continue;
            }
            if let Some(state) = data_line(&line) {
                inner.data_state = Some(state);
                continue;
            }
            let (level, message) = hub_line_level(&line, other_output);
            // Everything goes to the log file too: its logger's lines (IDs, counts, codes and
            // where an error was thrown) and other output, such as a crash's stack.
            log::log!(target: "hub", level, "{message}");
            push_log(&mut inner.logs, line);
        }
    }

    /// Notices the process ending and starts it again, waiting longer after each quick crash.
    fn watch(&self, generation: u64) {
        loop {
            thread::sleep(WATCH_EVERY);
            let mut inner = self.lock();
            if inner.generation != generation {
                return;
            }
            let exited = match inner.child.as_mut().map(Child::try_wait) {
                Some(Ok(None)) => continue,
                Some(Ok(Some(status))) => status.code(),
                Some(Err(_)) => {
                    // Its state can't be read: stop it, rather than leave it running unwatched
                    // beside the one started next.
                    if let Some(child) = inner.child.take() {
                        stop_child(child);
                    }
                    None
                }
                None => None,
            };
            inner.child = None;
            inner.stdin = None;
            inner.announcement = None;
            let quick = inner
                .started_at
                .is_some_and(|started| started.elapsed() < QUICK_CRASH);
            inner.quick_crashes = if quick { inner.quick_crashes + 1 } else { 1 };
            let code = exited.map_or_else(|| "none".to_string(), |code| code.to_string());
            let failure = failure_code(&inner.logs);
            push_log(&mut inner.logs, format!("{HUB_STOPPED} (exit code {code})"));
            if inner.quick_crashes >= MAX_QUICK_CRASHES || KEY_FAILURES.contains(&failure) {
                inner.phase = Phase::Failed;
                inner.error = Some(failure);
                return;
            }
            inner.phase = Phase::Restarting;
            inner.restarts += 1;
            let wait = Duration::from_secs(1 << inner.quick_crashes.min(5));
            drop(inner);
            thread::sleep(wait);
            if self.lock().generation != generation {
                return;
            }
            self.start(true);
            return;
        }
    }

    /// Closes the hub's stdin so it shuts down cleanly, then waits; kills it only if it hangs.
    pub fn stop(&self) {
        // Phones aren't told of a hub that isn't there.
        crate::nearby::stop();
        let (child, stdin, wait) = {
            let mut inner = self.lock();
            // A hub busy encrypting doesn't hear its stdin close. Stopping it at any point is
            // safe, and the next start begins again.
            let wait = if inner.data_state == Some(DataState::Encrypting) {
                Duration::ZERO
            } else {
                STOP_WAIT
            };
            inner.generation += 1;
            inner.phase = Phase::Off;
            inner.announcement = None;
            (inner.child.take(), inner.stdin.take(), wait)
        };
        drop(stdin);
        let Some(mut child) = child else { return };
        let deadline = Instant::now() + wait;
        while Instant::now() < deadline {
            if !matches!(child.try_wait(), Ok(None)) {
                return;
            }
            thread::sleep(Duration::from_millis(50));
        }
        crate::error::warn_on_err("stop hub", child.kill());
        crate::error::warn_on_err("stop hub", child.wait());
    }
}

/// Stops a process that isn't wanted: closes its stdin, then kills it.
fn stop_child(mut child: Child) {
    drop(child.stdin.take());
    crate::error::warn_on_err("stop hub", child.kill());
    crate::error::warn_on_err("stop hub", child.wait());
}

fn tell_log_level(stdin: &mut Option<ChildStdin>, detailed: bool) {
    let Some(stdin) = stdin.as_mut() else { return };
    let line: &[u8] = if detailed {
        b"log-level detailed\n"
    } else {
        b"log-level normal\n"
    };
    crate::error::warn_on_err(
        "tell the hub its log level",
        stdin.write_all(line).and_then(|()| stdin.flush()),
    );
}

/// The level and text of a line of hub output. Its logger writes `LEVEL [scope] message {fields}`
/// (apps/server/src/log-sink.ts); anything else gets the stream's own level.
fn hub_line_level(line: &str, other_output: log::Level) -> (log::Level, &str) {
    let levels = [
        ("DEBUG ", log::Level::Debug),
        ("INFO ", log::Level::Info),
        ("WARN ", log::Level::Warn),
        ("ERROR ", log::Level::Error),
    ];
    for (prefix, level) in levels {
        if let Some(message) = line.strip_prefix(prefix) {
            if message.starts_with('[') {
                return (level, message);
            }
        }
    }
    (other_output, line)
}

fn home_dir() -> Option<String> {
    std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .ok()
        .filter(|home| home.len() > 3)
}

/// A crash's stack names files under the user's folder, and with it their user name: `~` instead.
fn without_home(line: &str, home: Option<&str>) -> String {
    let Some(home) = home else {
        return line.to_string();
    };
    line.replace(home, "~")
        .replace(&home.replace('\\', "/"), "~")
}

pub(super) fn push_log(logs: &mut VecDeque<String>, line: String) {
    if logs.len() == LOG_LINES {
        logs.pop_front();
    }
    logs.push_back(line);
}

/// Why the hub stopped, from what it logged since it last stopped.
fn failure_code(logs: &VecDeque<String>) -> &'static str {
    let mut lines = logs
        .iter()
        .rev()
        .take_while(|line| !line.starts_with(HUB_STOPPED));
    lines
        .find_map(|line| {
            if line.contains("EADDRINUSE") {
                return Some("hub_port_in_use");
            }
            KEY_FAILURES.into_iter().find(|code| line.contains(code))
        })
        .unwrap_or("hub_crashed")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn names_a_port_already_in_use() {
        let mut logs = VecDeque::new();
        push_log(
            &mut logs,
            "[server] startup failed { error: 'listen EADDRINUSE: address already in use' }".into(),
        );
        assert_eq!(failure_code(&logs), "hub_port_in_use");
        assert_eq!(failure_code(&VecDeque::new()), "hub_crashed");
    }

    #[test]
    fn names_a_missing_key_until_the_hub_is_started_again() {
        let mut logs = VecDeque::new();
        push_log(
            &mut logs,
            r#"ERROR [server] startup failed {"code":"hub_data_needs_recovery_key"}"#.into(),
        );
        assert_eq!(failure_code(&logs), "hub_data_needs_recovery_key");
        push_log(&mut logs, format!("{HUB_STOPPED} (exit code 1)"));
        push_log(&mut logs, "INFO [server] listening {}".into());
        assert_eq!(failure_code(&logs), "hub_crashed");
    }

    #[test]
    fn keeps_only_the_latest_log_lines() {
        let mut logs = VecDeque::new();
        for n in 0..(LOG_LINES + 5) {
            push_log(&mut logs, n.to_string());
        }
        assert_eq!(logs.len(), LOG_LINES);
        assert_eq!(logs.front().map(String::as_str), Some("5"));
    }

    #[test]
    fn reads_the_level_from_the_hub_logger_line() {
        assert_eq!(
            hub_line_level(
                r#"ERROR [http] request failed {"code":"internal"}"#,
                log::Level::Info
            ),
            (
                log::Level::Error,
                r#"[http] request failed {"code":"internal"}"#
            )
        );
        assert_eq!(
            hub_line_level("INFO [server] listening {}", log::Level::Warn),
            (log::Level::Info, "[server] listening {}")
        );
        // A crash's stack keeps the level of the stream it came on.
        assert_eq!(
            hub_line_level("    at main (index.ts:3:1)", log::Level::Warn),
            (log::Level::Warn, "    at main (index.ts:3:1)")
        );
        assert_eq!(
            hub_line_level("INFO without a scope", log::Level::Info),
            (log::Level::Info, "INFO without a scope")
        );
    }

    #[test]
    fn leaves_the_user_folder_out_of_hub_output() {
        let home = Some(r"C:\Users\made-up-name");
        assert_eq!(
            without_home(r"at f (C:\Users\made-up-name\AppData\x.js:1:2)", home),
            r"at f (~\AppData\x.js:1:2)"
        );
        assert_eq!(
            without_home("file:///C:/Users/made-up-name/a.js", home),
            "file:///~/a.js"
        );
        assert_eq!(without_home("no path here", None), "no path here");
    }
}
