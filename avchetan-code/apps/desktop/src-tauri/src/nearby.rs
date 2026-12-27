//! Shows this PC to phones over Bluetooth Low Energy (docs/product/screen-time-goals.md §4), for
//! networks where a phone can't find the hub by itself. It broadcasts the bytes the webview made
//! (`packages/sync/src/nearby.ts`: a changing tag, the local address and the port) and stops by
//! itself after 5 minutes, whatever happens to the webview. Also tells the webview when Windows'
//! network changed.

use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Runtime};

use crate::error::{CommandError, CommandResult};

const SHOWN_FOR: Duration = Duration::from_secs(5 * 60);
/// The same as `NEARBY_BYTES` and the most addresses in `packages/sync/src/nearby.ts`.
const PAYLOAD_BYTES: usize = 15;
const MOST_PAYLOADS: usize = 3;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Bluetooth {
    Ready,
    Off,
    /// No adapter, or one that can't broadcast.
    None,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NearbyStatus {
    bluetooth: Bluetooth,
    seconds_left: u64,
}

struct Broadcast {
    publishers: Vec<platform::Publisher>,
    ends_at: Instant,
}

struct State {
    broadcast: Option<Broadcast>,
    /// Bumped on every start and stop, so an older broadcast's timer leaves a newer one alone.
    generation: u64,
}

static STATE: Mutex<State> = Mutex::new(State {
    broadcast: None,
    generation: 0,
});

fn lock() -> MutexGuard<'static, State> {
    // A panic while holding the lock leaves plain data behind; keep using it.
    STATE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Ends the broadcast, also when the hub stops. Dropping a publisher stops it.
pub fn stop() {
    let mut state = lock();
    state.generation += 1;
    state.broadcast = None;
}

fn check(payloads: &[Vec<u8>]) -> CommandResult<()> {
    let fits = (1..=MOST_PAYLOADS).contains(&payloads.len())
        && payloads
            .iter()
            .all(|payload| payload.len() == PAYLOAD_BYTES);
    if fits {
        Ok(())
    } else {
        Err(CommandError::new("internal", "Not a nearby broadcast"))
    }
}

fn failed(error: impl std::fmt::Display) -> CommandError {
    CommandError::new("bluetooth_failed", error.to_string())
}

#[tauri::command(async)]
pub fn nearby_status() -> NearbyStatus {
    let bluetooth = platform::bluetooth();
    let state = lock();
    // Bluetooth turned off meanwhile ends a broadcast before its time.
    let seconds_left = state
        .broadcast
        .as_ref()
        .filter(|shown| shown.publishers.iter().any(platform::Publisher::is_on))
        .map_or(0, |shown| {
            shown
                .ends_at
                .saturating_duration_since(Instant::now())
                .as_secs()
        });
    NearbyStatus {
        bluetooth,
        seconds_left,
    }
}

#[tauri::command(async)]
pub fn nearby_show(payloads: Vec<Vec<u8>>) -> CommandResult<()> {
    check(&payloads)?;
    match platform::bluetooth() {
        Bluetooth::Ready => {}
        Bluetooth::Off => {
            return Err(CommandError::new(
                "bluetooth_off",
                "Bluetooth is off on this PC",
            ))
        }
        Bluetooth::None => {
            return Err(CommandError::new(
                "bluetooth_unavailable",
                "This PC's Bluetooth can't broadcast",
            ))
        }
    }
    stop();
    let publishers = platform::start(&payloads).map_err(failed)?;
    if publishers.is_empty() {
        return Err(failed("Windows did not start the broadcast"));
    }
    log::info!("shown to phones over Bluetooth ({})", publishers.len());
    let generation = {
        let mut state = lock();
        state.generation += 1;
        state.broadcast = Some(Broadcast {
            publishers,
            ends_at: Instant::now() + SHOWN_FOR,
        });
        state.generation
    };
    std::thread::spawn(move || {
        std::thread::sleep(SHOWN_FOR);
        let mut state = lock();
        if state.generation == generation {
            state.broadcast = None;
        }
    });
    Ok(())
}

#[tauri::command(async)]
pub fn nearby_stop() {
    stop();
}

/// Tells the webview about each network change, for as long as the app runs.
pub fn watch_network<R: Runtime>(app: &AppHandle<R>) {
    if let Err(error) = platform::watch_network(app.clone()) {
        log::warn!("could not watch for network changes: {error}");
    }
}

#[cfg(windows)]
mod platform {
    use std::time::{Duration, Instant};

    use tauri::{AppHandle, Emitter, Runtime};
    use windows::core::Result;
    use windows::Devices::Bluetooth::Advertisement::{
        BluetoothLEAdvertisementPublisher, BluetoothLEAdvertisementPublisherStatus as Status,
        BluetoothLEManufacturerData,
    };
    use windows::Devices::Bluetooth::BluetoothAdapter;
    use windows::Devices::Radios::RadioState;
    use windows::Networking::Connectivity::{NetworkInformation, NetworkStatusChangedEventHandler};
    use windows::Storage::Streams::DataWriter;

    use super::Bluetooth;

    /// For data that belongs to no registered company (`NEARBY_COMPANY_ID`).
    const COMPANY_ID: u16 = 0xFFFF;
    const START_WAIT: Duration = Duration::from_secs(5);

    pub struct Publisher(BluetoothLEAdvertisementPublisher);

    impl Publisher {
        fn start(payload: &[u8]) -> Result<Self> {
            let writer = DataWriter::new()?;
            writer.WriteBytes(payload)?;
            let data = BluetoothLEManufacturerData::Create(COMPANY_ID, &writer.DetachBuffer()?)?;
            let publisher = BluetoothLEAdvertisementPublisher::new()?;
            publisher
                .Advertisement()?
                .ManufacturerData()?
                .Append(&data)?;
            publisher.Start()?;
            Ok(Self(publisher))
        }

        fn status(&self) -> Status {
            self.0.Status().unwrap_or(Status::Aborted)
        }

        pub fn is_on(&self) -> bool {
            self.status() == Status::Started
        }
    }

    impl Drop for Publisher {
        fn drop(&mut self) {
            // One Windows ended itself (Bluetooth turned off) has nothing left to stop.
            if self.is_on() {
                crate::error::warn_on_err("stop the Bluetooth broadcast", self.0.Stop());
            }
        }
    }

    /// Starts one publisher for each payload and keeps those Windows really started: an adapter
    /// may allow fewer at once.
    pub fn start(payloads: &[Vec<u8>]) -> Result<Vec<Publisher>> {
        let mut publishers = payloads
            .iter()
            .map(|payload| Publisher::start(payload))
            .collect::<Result<Vec<_>>>()?;
        let deadline = Instant::now() + START_WAIT;
        while Instant::now() < deadline
            && publishers
                .iter()
                .any(|p| matches!(p.status(), Status::Created | Status::Waiting))
        {
            std::thread::sleep(Duration::from_millis(50));
        }
        publishers.retain(Publisher::is_on);
        Ok(publishers)
    }

    pub fn bluetooth() -> Bluetooth {
        // No adapter is an error here, not an empty answer.
        read_bluetooth().unwrap_or(Bluetooth::None)
    }

    fn read_bluetooth() -> Result<Bluetooth> {
        let adapter = BluetoothAdapter::GetDefaultAsync()?.join()?;
        if !adapter.IsLowEnergySupported()? || !adapter.IsPeripheralRoleSupported()? {
            return Ok(Bluetooth::None);
        }
        let on = adapter.GetRadioAsync()?.join()?.State()? == RadioState::On;
        Ok(if on { Bluetooth::Ready } else { Bluetooth::Off })
    }

    pub fn watch_network<R: Runtime>(app: AppHandle<R>) -> Result<()> {
        let handler = NetworkStatusChangedEventHandler::new(move |_| {
            crate::error::warn_on_err(
                "tell about a network change",
                app.emit("network:changed", ()),
            );
            Ok(())
        });
        // Kept until the app ends, so its token isn't needed.
        NetworkInformation::NetworkStatusChanged(&handler).map(|_| ())
    }
}

#[cfg(not(windows))]
mod platform {
    use tauri::{AppHandle, Runtime};

    use super::Bluetooth;

    /// Windows only for now (macOS/Linux are unscheduled).
    pub struct Publisher;

    impl Publisher {
        pub fn is_on(&self) -> bool {
            false
        }
    }

    pub fn start(_payloads: &[Vec<u8>]) -> Result<Vec<Publisher>, String> {
        Ok(Vec::new())
    }

    pub fn bluetooth() -> Bluetooth {
        Bluetooth::None
    }

    pub fn watch_network<R: Runtime>(_app: AppHandle<R>) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_one_to_three_payloads_of_the_right_size() {
        let payload = vec![0u8; PAYLOAD_BYTES];
        assert!(check(std::slice::from_ref(&payload)).is_ok());
        assert!(check(&vec![payload.clone(); 3]).is_ok());
        assert!(check(&vec![payload; 4]).is_err());
        assert!(check(&[]).is_err());
        assert!(check(&[vec![0u8; 14]]).is_err());
    }

    /// By hand, on a PC with Bluetooth on: `cargo test broadcasts_for_a_moment -- --ignored`.
    #[test]
    #[ignore = "broadcasts over the real Bluetooth for 2 s"]
    fn broadcasts_for_a_moment() {
        assert_eq!(platform::bluetooth(), Bluetooth::Ready);
        let made_up = vec![1, 0, 0, 0, 0, 0, 0, 0, 0, 192, 168, 1, 20, 0x22, 0x53];
        nearby_show(vec![made_up.clone(), made_up]).unwrap();
        std::thread::sleep(Duration::from_secs(2));
        let left = nearby_status().seconds_left;
        assert!((290..300).contains(&left), "{left}");
        nearby_stop();
        assert_eq!(nearby_status().seconds_left, 0);
    }
}
