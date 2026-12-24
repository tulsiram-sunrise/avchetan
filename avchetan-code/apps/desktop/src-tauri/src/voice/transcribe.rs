//! Speech to text with whisper.cpp: 16 kHz audio, English or Hindi, Whisper's noise tags dropped.

use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;

use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

use super::{Inner, LoadedModel, WHISPER_RATE};

/// Linear resampling to 16 kHz: plenty for speech, and no extra dependency.
pub(super) fn to_whisper_rate(samples: &[f32], rate: u32) -> Vec<f32> {
    if rate == WHISPER_RATE || samples.is_empty() {
        return samples.to_vec();
    }
    let step = f64::from(rate) / f64::from(WHISPER_RATE);
    let count = (samples.len() as f64 / step).floor() as usize;
    (0..count)
        .map(|i| {
            let at = i as f64 * step;
            let index = at.floor() as usize;
            let frac = (at - index as f64) as f32;
            let a = samples[index];
            let b = *samples.get(index + 1).unwrap_or(&a);
            a + (b - a) * frac
        })
        .collect()
}

pub(super) fn transcribe(
    shared: &Mutex<Inner>,
    used: &AtomicU64,
    path: &Path,
    language: Option<&str>,
    audio: &[f32],
) -> Result<String, &'static str> {
    used.fetch_add(1, Ordering::SeqCst);
    let loaded = shared
        .lock()
        .map_err(|_| "transcription_failed")?
        .model
        .as_ref()
        .filter(|model| model.path == path)
        .map(|model| Arc::clone(&model.context));
    let context = match loaded {
        Some(context) => context,
        None => {
            // Loading takes seconds: outside the lock, so stop, cancel and a new recording
            // don't wait for it.
            let path_str = path.to_str().ok_or("transcription_failed")?;
            let context =
                WhisperContext::new_with_params(path_str, WhisperContextParameters::default())
                    .map_err(|error| {
                        log::error!("speech model didn't load: {error}");
                        "transcription_failed"
                    })?;
            let context = Arc::new(context);
            shared.lock().map_err(|_| "transcription_failed")?.model = Some(LoadedModel {
                path: path.to_owned(),
                context: Arc::clone(&context),
            });
            context
        }
    };
    let mut state = context.create_state().map_err(|_| "transcription_failed")?;
    let threads = thread::available_parallelism().map_or(4, |n| n.get().min(8));
    let language = match language {
        Some(code) => code,
        None => detect_english_or_hindi(&mut state, audio, threads),
    };
    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    params.set_n_threads(i32::try_from(threads).unwrap_or(4));
    params.set_language(Some(language));
    if language == "hi" {
        params.set_initial_prompt(HINGLISH_PROMPT);
    }
    params.set_translate(false);
    params.set_no_context(true);
    params.set_suppress_blank(true);
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);
    state.full(params, audio).map_err(|error| {
        log::error!("transcription failed: {error}");
        "transcription_failed"
    })?;
    let mut text = String::new();
    for segment in state.as_iter() {
        if let Ok(part) = segment.to_str_lossy() {
            text.push_str(&part);
        }
    }
    used.fetch_add(1, Ordering::SeqCst);
    Ok(clean_transcript(&text))
}

/// Shown to Whisper before Hindi speech: an example of how mixed speech is written, so Hindi stays
/// in Devanagari and English words stay in English letters (docs/product/voice-capture.md).
const HINGLISH_PROMPT: &str =
    "आज सुबह gym गया, फिर office में meeting थी। Tomorrow plumber को call करना है।";

/// "Detect automatically" means English or Hindi, the languages Avchetan's voice is for. Left to
/// itself Whisper picks from about 100, and spoken Hindi often comes out as Urdu (the same spoken
/// language) or, on a short noisy clip, something else entirely.
fn detect_english_or_hindi(
    state: &mut whisper_rs::WhisperState,
    audio: &[f32],
    threads: usize,
) -> &'static str {
    let probabilities = state
        .pcm_to_mel(audio, threads)
        .and_then(|()| state.lang_detect(0, threads))
        .map(|(_, probabilities)| probabilities);
    match probabilities {
        Ok(probabilities) => pick_english_or_hindi(&probabilities),
        Err(error) => {
            log::warn!("language detection failed: {error}");
            "hi"
        }
    }
}

fn pick_english_or_hindi(probabilities: &[f32]) -> &'static str {
    let p = |code: &str| {
        whisper_rs::get_lang_id(code)
            .and_then(|id| usize::try_from(id).ok())
            .and_then(|id| probabilities.get(id).copied())
            .unwrap_or(0.0)
    };
    if p("en") >= p("hi") + p("ur") {
        "en"
    } else {
        "hi"
    }
}

/// Whisper marks silence and noise with bracketed tags such as `[BLANK_AUDIO]` or `(music)`;
/// those aren't words someone said.
fn clean_transcript(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut depth = 0u32;
    for c in text.chars() {
        match c {
            '[' | '(' => depth += 1,
            ']' | ')' if depth > 0 => depth -= 1,
            _ if depth == 0 => out.push(c),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;
    use std::time::Instant;

    use super::*;

    #[test]
    fn resamples_to_16k() {
        let one_second_48k = vec![0.5f32; 48_000];
        let out = to_whisper_rate(&one_second_48k, 48_000);
        assert_eq!(out.len(), 16_000);
        assert!(out.iter().all(|s| (s - 0.5).abs() < 1e-6));
        let ramp: Vec<f32> = (0..8).map(|i| i as f32).collect();
        assert_eq!(to_whisper_rate(&ramp, 32_000), vec![0.0, 2.0, 4.0, 6.0]);
        assert_eq!(to_whisper_rate(&ramp, 16_000), ramp);
        assert!(to_whisper_rate(&[], 44_100).is_empty());
    }

    #[test]
    fn drops_whisper_noise_tags() {
        assert_eq!(clean_transcript(" [BLANK_AUDIO] "), "");
        assert_eq!(clean_transcript(" आज gym  गया (music) "), "आज gym गया");
        assert_eq!(
            clean_transcript("ran 5k [ Laughter ] today"),
            "ran 5k today"
        );
    }

    /// 16-bit PCM mono WAV → samples and rate (test helper; the app never writes or reads WAV).
    fn read_wav(bytes: &[u8]) -> (Vec<f32>, u32) {
        let rate = u32::from_le_bytes(bytes[24..28].try_into().unwrap());
        let mut at = 12;
        while &bytes[at..at + 4] != b"data" {
            let size = u32::from_le_bytes(bytes[at + 4..at + 8].try_into().unwrap()) as usize;
            at += 8 + size;
        }
        let samples = bytes[at + 8..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|pair| f32::from(i16::from_le_bytes(*pair)) / 32768.0)
            .collect();
        (samples, rate)
    }

    /// Runs a real recording through Whisper. Needs a downloaded model, so it only runs by hand:
    /// `AVCHETAN_TEST_MODEL=<ggml-*.bin> AVCHETAN_TEST_WAV=<16-bit mono .wav>
    /// cargo test transcribes_a_recording -- --ignored --nocapture`
    #[test]
    #[ignore = "needs a speech model and a recording"]
    fn transcribes_a_recording() {
        let model = PathBuf::from(std::env::var("AVCHETAN_TEST_MODEL").unwrap());
        let wav = fs::read(std::env::var("AVCHETAN_TEST_WAV").unwrap()).unwrap();
        let language = std::env::var("AVCHETAN_TEST_LANGUAGE").ok();
        let (samples, rate) = read_wav(&wav);
        let audio = to_whisper_rate(&samples, rate);
        let shared = Mutex::new(Inner::default());
        let used = AtomicU64::new(0);
        let started = Instant::now();
        let text = transcribe(&shared, &used, &model, language.as_deref(), &audio).unwrap();
        println!(
            "{:.1} s of audio in {} ms: {text}",
            audio.len() as f32 / WHISPER_RATE as f32,
            started.elapsed().as_millis()
        );
        assert!(!text.is_empty());
        // The second run reuses the loaded model.
        assert!(shared.lock().unwrap().model.is_some());
    }

    #[test]
    fn detection_chooses_only_between_english_and_hindi() {
        let mut probabilities = vec![0.0f32; 100];
        let at = |code: &str| usize::try_from(whisper_rs::get_lang_id(code).unwrap()).unwrap();
        probabilities[at("ur")] = 0.5;
        probabilities[at("hi")] = 0.2;
        probabilities[at("en")] = 0.3;
        assert_eq!(
            pick_english_or_hindi(&probabilities),
            "hi",
            "Urdu counts as Hindi"
        );
        probabilities[at("en")] = 0.8;
        assert_eq!(pick_english_or_hindi(&probabilities), "en");
        let mut chinese = vec![0.0f32; 100];
        chinese[at("zh")] = 0.9;
        chinese[at("hi")] = 0.06;
        chinese[at("en")] = 0.04;
        assert_eq!(pick_english_or_hindi(&chinese), "hi", "never Chinese");
    }
}
