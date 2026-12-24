//! The microphone: opening it, mono samples from any format, and the level meter.

use std::sync::{Arc, Mutex};
use std::time::Instant;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{ErrorKind, SampleFormat, SizedSample, Stream};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Runtime};

use super::{EVENT_LEVEL, LEVEL_EVERY, MAX_RECORDING};
use crate::error::{CommandError, CommandResult};

fn mic_error(error: &cpal::Error) -> CommandError {
    match error.kind() {
        ErrorKind::PermissionDenied => CommandError::new(
            "mic_permission_denied",
            "Windows blocked the microphone for desktop apps",
        ),
        _ => CommandError::new("mic_unavailable", format!("microphone: {error}")),
    }
}

fn find_device(name: &str) -> CommandResult<cpal::Device> {
    let host = cpal::default_host();
    if !name.is_empty() {
        let devices = host.input_devices().map_err(|e| mic_error(&e))?;
        for device in devices {
            if device.description().is_ok_and(|d| d.name() == name) {
                return Ok(device);
            }
        }
    }
    // A chosen microphone that was unplugged falls back to the default.
    host.default_input_device()
        .ok_or_else(|| CommandError::new("mic_unavailable", "no microphone found"))
}

/// Opens the microphone. Samples arrive mono, at the device's rate; the level goes to `label`.
pub(super) fn open_stream<R: Runtime>(
    app: &AppHandle<R>,
    label: &str,
    device: &str,
    samples: Arc<Mutex<Vec<f32>>>,
) -> CommandResult<(Stream, u32)> {
    let device = find_device(device)?;
    let config = device.default_input_config().map_err(|e| mic_error(&e))?;
    let rate = config.sample_rate();
    let channels = usize::from(config.channels()).max(1);
    let level = LevelMeter::new(app.clone(), label.to_owned());
    let stream = match config.sample_format() {
        SampleFormat::F32 => build::<f32, R>(&device, &config.config(), channels, samples, level),
        SampleFormat::I16 => build::<i16, R>(&device, &config.config(), channels, samples, level),
        SampleFormat::U16 => build::<u16, R>(&device, &config.config(), channels, samples, level),
        SampleFormat::I32 => build::<i32, R>(&device, &config.config(), channels, samples, level),
        other => {
            return Err(CommandError::new(
                "mic_unavailable",
                format!("unsupported microphone format {other}"),
            ))
        }
    }
    .map_err(|e| mic_error(&e))?;
    stream.play().map_err(|e| mic_error(&e))?;
    Ok((stream, rate))
}

fn build<T, R: Runtime>(
    device: &cpal::Device,
    config: &cpal::StreamConfig,
    channels: usize,
    samples: Arc<Mutex<Vec<f32>>>,
    mut level: LevelMeter<R>,
) -> Result<Stream, cpal::Error>
where
    T: SizedSample,
    f32: cpal::FromSample<T>,
{
    let max = MAX_RECORDING.as_secs() as usize * config.sample_rate as usize + 1;
    device.build_input_stream::<T, _, _>(
        *config,
        move |data: &[T], _| {
            let mono = downmix(data, channels);
            level.push(&mono);
            if let Ok(mut all) = samples.lock() {
                if all.len() < max {
                    all.extend_from_slice(&mono);
                }
            }
        },
        |error| log::warn!("microphone: {error}"),
        None,
    )
}

/// Averages interleaved channels into one.
fn downmix<T>(data: &[T], channels: usize) -> Vec<f32>
where
    T: SizedSample,
    f32: cpal::FromSample<T>,
{
    data.chunks(channels)
        .map(|frame| {
            frame
                .iter()
                .map(|s| <f32 as cpal::FromSample<T>>::from_sample_(*s))
                .sum::<f32>()
                / frame.len() as f32
        })
        .collect()
}

struct LevelMeter<R: Runtime> {
    app: AppHandle<R>,
    label: String,
    last: Instant,
    peak: f32,
}

impl<R: Runtime> LevelMeter<R> {
    fn new(app: AppHandle<R>, label: String) -> Self {
        Self {
            app,
            label,
            last: Instant::now(),
            peak: 0.0,
        }
    }

    fn push(&mut self, mono: &[f32]) {
        let rms = (mono.iter().map(|s| s * s).sum::<f32>() / mono.len().max(1) as f32).sqrt();
        self.peak = self.peak.max(rms);
        if self.last.elapsed() >= LEVEL_EVERY {
            let _ = self
                .app
                .emit_to(&self.label, EVENT_LEVEL, meter_level(self.peak));
            self.peak = 0.0;
            self.last = Instant::now();
        }
    }
}

/// RMS → 0-1 for the meter, on a decibel scale (-60 dB to -10 dB), so a quiet microphone still
/// moves it and silence doesn't.
fn meter_level(rms: f32) -> f32 {
    if rms <= 0.0 {
        return 0.0;
    }
    ((20.0 * rms.log10() + 60.0) / 50.0).clamp(0.0, 1.0)
}

#[derive(Serialize)]
pub struct Microphone {
    name: String,
    default: bool,
}

#[tauri::command]
pub fn voice_devices() -> CommandResult<Vec<Microphone>> {
    let host = cpal::default_host();
    let default = host
        .default_input_device()
        .and_then(|d| d.description().ok())
        .map(|d| d.name().to_owned());
    let devices = host.input_devices().map_err(|e| mic_error(&e))?;
    Ok(devices
        .filter_map(|device| device.description().ok())
        .map(|d| Microphone {
            default: default.as_deref() == Some(d.name()),
            name: d.name().to_owned(),
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn meter_uses_decibels() {
        assert!(meter_level(0.0).abs() < f32::EPSILON);
        assert!(
            meter_level(0.000_004).abs() < f32::EPSILON,
            "near silence shows nothing"
        );
        assert!(
            (meter_level(0.001) - 0.0).abs() < 1e-5,
            "-60 dB is the floor"
        );
        assert!(
            (meter_level(0.01) - 0.4).abs() < 1e-5,
            "quiet speech moves it"
        );
        assert!((meter_level(1.0) - 1.0).abs() < f32::EPSILON);
    }

    #[test]
    fn downmixes_stereo() {
        assert_eq!(downmix(&[1.0f32, 0.0, 0.5, 0.5], 2), vec![0.5, 0.5]);
        assert_eq!(downmix(&[0.25f32, 0.75], 1), vec![0.25, 0.75]);
    }
}
