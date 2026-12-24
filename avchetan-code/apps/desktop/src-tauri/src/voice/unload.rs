//! Frees the speech model's memory a while after its last use.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use super::{Inner, UNLOAD_AFTER};

/// Drops the loaded model `UNLOAD_AFTER` its last use, with one thread for the whole app
/// instead of one per dictation. Each dictation sends a note when it ends.
#[derive(Default)]
pub(super) struct Unloader {
    tx: Mutex<Option<Sender<()>>>,
}

impl Unloader {
    pub(super) fn sender(
        &self,
        shared: &Arc<Mutex<Inner>>,
        used: &Arc<AtomicU64>,
    ) -> Option<Sender<()>> {
        let mut tx = self.tx.lock().ok()?;
        if tx.is_none() {
            let (sender, rx) = mpsc::channel();
            let (shared, used) = (Arc::clone(shared), Arc::clone(used));
            thread::spawn(move || {
                unload_loop(&rx, UNLOAD_AFTER, &used, || match shared.lock() {
                    Ok(mut inner) => {
                        inner.model = None;
                        true
                    }
                    Err(_) => false,
                });
            });
            *tx = Some(sender);
        }
        tx.clone()
    }
}

/// Waits for a use without waking, then for `after` with no further use, and calls `unload`
/// unless the model was used meanwhile (a dictation still running bumps `used` and sends its
/// own note when it ends). Returns when every sender is gone or `unload` fails.
fn unload_loop(
    rx: &mpsc::Receiver<()>,
    after: Duration,
    used: &AtomicU64,
    mut unload: impl FnMut() -> bool,
) {
    while rx.recv().is_ok() {
        let mut seen = used.load(Ordering::SeqCst);
        loop {
            match rx.recv_timeout(after) {
                Ok(()) => seen = used.load(Ordering::SeqCst),
                Err(RecvTimeoutError::Timeout) => {
                    if used.load(Ordering::SeqCst) != seen {
                        seen = used.load(Ordering::SeqCst);
                        continue;
                    }
                    if !unload() {
                        return;
                    }
                    break;
                }
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
    }
}

#[cfg(test)]
mod unload_tests {
    use super::*;

    #[test]
    fn unloads_once_after_the_last_use_and_not_while_in_use() {
        let (tx, rx) = mpsc::channel();
        let used = Arc::new(AtomicU64::new(0));
        let unloads = Arc::new(AtomicU64::new(0));
        let (thread_used, thread_unloads) = (Arc::clone(&used), Arc::clone(&unloads));
        let worker = thread::spawn(move || {
            unload_loop(&rx, Duration::from_millis(60), &thread_used, || {
                thread_unloads.fetch_add(1, Ordering::SeqCst);
                true
            });
        });

        // Three uses close together: one unload, after the last.
        for _ in 0..3 {
            tx.send(()).unwrap();
            thread::sleep(Duration::from_millis(20));
        }
        assert_eq!(unloads.load(Ordering::SeqCst), 0);
        thread::sleep(Duration::from_millis(150));
        assert_eq!(unloads.load(Ordering::SeqCst), 1);

        // A dictation starts after a note and is still running when the time is up: kept.
        tx.send(()).unwrap();
        thread::sleep(Duration::from_millis(30));
        used.fetch_add(1, Ordering::SeqCst);
        thread::sleep(Duration::from_millis(50));
        assert_eq!(unloads.load(Ordering::SeqCst), 1);
        // It ends and sends its note: dropped once more after the wait.
        tx.send(()).unwrap();
        thread::sleep(Duration::from_millis(150));
        assert_eq!(unloads.load(Ordering::SeqCst), 2);

        drop(tx);
        worker.join().unwrap();
    }
}
