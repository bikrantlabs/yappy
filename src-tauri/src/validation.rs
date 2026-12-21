use std::path::Path;

use crate::audio::{MAX_SAMPLE_RATE, MIN_SAMPLE_RATE};
use crate::error::AppError;

pub const MAX_UPLOAD_BYTES: u64 = 25 * 1024 * 1024;
pub const MAX_VOICE_NAME_LENGTH: usize = 80;
pub const MAX_TEXT_LENGTH: usize = 50_000;
pub const MIN_RECORDING_SECONDS: f64 = 10.0;
pub const MAX_RECORDING_SECONDS: u32 = 60;

pub const TEMPERATURE_MIN: f64 = 0.0;
pub const TEMPERATURE_MAX: f64 = 2.0;
pub const DEFAULT_TEMPERATURE: f64 = 0.3;
pub const NOISE_CLAMP_MIN: f64 = 0.0;
pub const NOISE_CLAMP_MAX: f64 = 2.0;
pub const DEFAULT_NOISE_CLAMP: f64 = 1.0;

#[derive(Debug, PartialEq)]
pub struct ValidatedVoice {
    pub name: String,
    pub extension: String,
}

#[derive(Debug, PartialEq)]
pub struct ValidatedGeneration {
    pub text: String,
    pub voice_id: String,
    pub temperature: f64,
    pub noise_clamp: f64,
}

pub fn validate_voice_name(name: &str) -> Result<String, AppError> {
    let trimmed_name = name.trim();
    let name_length = trimmed_name.chars().count();
    if trimmed_name.is_empty() || name_length > MAX_VOICE_NAME_LENGTH {
        return Err(AppError::invalid_input(
            "Voice names must be between 1 and 80 characters.",
        ));
    }
    Ok(trimmed_name.to_string())
}

pub fn validate_recording(sample_rate: u32, sample_count: usize) -> Result<(), AppError> {
    if !(MIN_SAMPLE_RATE..=MAX_SAMPLE_RATE).contains(&sample_rate) {
        return Err(AppError::invalid_input(
            "The microphone sample rate is not supported.",
        ));
    }
    let duration_seconds = sample_count as f64 / sample_rate as f64;
    if duration_seconds < MIN_RECORDING_SECONDS {
        return Err(AppError::invalid_input(
            "Record at least 10 seconds of audio.",
        ));
    }
    if duration_seconds > MAX_RECORDING_SECONDS as f64 {
        return Err(AppError::invalid_input(
            "Recordings must be 1 minute or shorter.",
        ));
    }
    Ok(())
}

pub fn validate_voice_upload(
    name: &str,
    file_name: &str,
    byte_len: u64,
) -> Result<ValidatedVoice, AppError> {
    if byte_len > MAX_UPLOAD_BYTES {
        return Err(AppError::upload_too_large());
    }
    if byte_len == 0 {
        return Err(AppError::invalid_input(
            "Choose a non-empty WAV or MP3 audio file.",
        ));
    }

    let extension = Path::new(file_name)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if extension != "wav" && extension != "mp3" {
        return Err(AppError::invalid_input(
            "Choose a WAV or MP3 file with a matching audio type.",
        ));
    }

    let trimmed_name = name.trim();
    let normalized_name = if trimmed_name.is_empty() {
        let derived = Path::new(file_name)
            .file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or_default();
        validate_voice_name(derived)?
    } else {
        validate_voice_name(trimmed_name)?
    };

    Ok(ValidatedVoice {
        name: normalized_name,
        extension,
    })
}

pub fn validate_generation(
    text: &str,
    voice_id: &str,
    temperature: Option<f64>,
    noise_clamp: Option<f64>,
) -> Result<ValidatedGeneration, AppError> {
    let normalized_text = text.trim();
    let normalized_voice_id = voice_id.trim();
    if normalized_text.is_empty() || normalized_voice_id.is_empty() {
        return Err(AppError::invalid_input(
            "Enter text and choose a saved voice.",
        ));
    }
    if normalized_text.chars().count() > MAX_TEXT_LENGTH {
        return Err(AppError::invalid_input_with_status(
            "Text must be 50,000 characters or fewer.",
            413,
        ));
    }

    let temperature = temperature.unwrap_or(DEFAULT_TEMPERATURE);
    if !temperature.is_finite() || !(TEMPERATURE_MIN..=TEMPERATURE_MAX).contains(&temperature) {
        return Err(AppError::invalid_input(format!(
            "Temperature must be between {TEMPERATURE_MIN} and {TEMPERATURE_MAX}."
        )));
    }

    let noise_clamp = noise_clamp.unwrap_or(DEFAULT_NOISE_CLAMP);
    if !noise_clamp.is_finite() || !(NOISE_CLAMP_MIN..=NOISE_CLAMP_MAX).contains(&noise_clamp) {
        return Err(AppError::invalid_input(format!(
            "Noise clamp must be between {NOISE_CLAMP_MIN} and {NOISE_CLAMP_MAX}."
        )));
    }

    Ok(ValidatedGeneration {
        text: normalized_text.to_string(),
        voice_id: normalized_voice_id.to_string(),
        temperature,
        noise_clamp,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;

    #[test]
    fn validates_voice_uploads_and_normalizes_names() {
        let named = validate_voice_upload("  My voice  ", "clip.WAV", 10).expect("named upload");
        assert_eq!(named.name, "My voice");
        assert_eq!(named.extension, "wav");

        let derived = validate_voice_upload("   ", "reference.mp3", 10).expect("derived name");
        assert_eq!(derived.name, "reference");
        assert_eq!(derived.extension, "mp3");

        let long_name = "a".repeat(MAX_VOICE_NAME_LENGTH + 1);
        let too_long = validate_voice_upload(&long_name, "voice.wav", 10).expect_err("long name");
        assert_eq!(too_long.code, ErrorCode::InvalidInput);
        assert_eq!(
            too_long.message,
            "Voice names must be between 1 and 80 characters."
        );

        let empty = validate_voice_upload("", "clip.wav", 0).expect_err("empty");
        assert_eq!(empty.code, ErrorCode::InvalidInput);
        assert_eq!(empty.message, "Choose a non-empty WAV or MP3 audio file.");

        let wrong_type = validate_voice_upload("Voice", "clip.txt", 10).expect_err("txt");
        assert_eq!(wrong_type.code, ErrorCode::InvalidInput);
        assert_eq!(
            wrong_type.message,
            "Choose a WAV or MP3 file with a matching audio type."
        );

        let oversized =
            validate_voice_upload("Voice", "clip.wav", MAX_UPLOAD_BYTES + 1).expect_err("large");
        assert_eq!(oversized.code, ErrorCode::UploadTooLarge);
        assert_eq!(oversized.status, 413);
        assert_eq!(oversized.message, "Audio files must be 25 MB or smaller.");
    }

    #[test]
    fn validates_recorded_voice_names_and_recording_bounds() {
        assert_eq!(
            validate_voice_name("  Evening host  ").expect("name"),
            "Evening host"
        );
        let empty = validate_voice_name("   ").expect_err("empty name");
        assert_eq!(empty.code, ErrorCode::InvalidInput);
        assert_eq!(
            empty.message,
            "Voice names must be between 1 and 80 characters."
        );
        let long = "a".repeat(MAX_VOICE_NAME_LENGTH + 1);
        assert!(validate_voice_name(&long).is_err());

        validate_recording(48_000, 48_000 * 10).expect("ten seconds");
        validate_recording(48_000, 48_000 * 60).expect("one minute");

        let short = validate_recording(48_000, 48_000 * 10 - 1).expect_err("short");
        assert_eq!(short.code, ErrorCode::InvalidInput);
        assert_eq!(short.message, "Record at least 10 seconds of audio.");

        let long_recording = validate_recording(48_000, 48_000 * 60 + 1).expect_err("too long");
        assert_eq!(long_recording.code, ErrorCode::InvalidInput);
        assert_eq!(
            long_recording.message,
            "Recordings must be 1 minute or shorter."
        );

        let bad_rate = validate_recording(1_000, 1_000).expect_err("bad rate");
        assert_eq!(bad_rate.code, ErrorCode::InvalidInput);
        assert_eq!(
            bad_rate.message,
            "The microphone sample rate is not supported."
        );
    }

    #[test]
    fn validates_generation_input_and_applies_defaults() {
        let defaults =
            validate_generation("  Hello  ", " preset:alba ", None, None).expect("defaults");
        assert_eq!(defaults.text, "Hello");
        assert_eq!(defaults.voice_id, "preset:alba");
        assert_eq!(defaults.temperature, 0.3);
        assert_eq!(defaults.noise_clamp, 1.0);

        let custom =
            validate_generation("Hello", "voice-1", Some(2.0), Some(0.0)).expect("custom bounds");
        assert_eq!(custom.temperature, 2.0);
        assert_eq!(custom.noise_clamp, 0.0);

        let empty = validate_generation("  ", "voice-1", None, None).expect_err("empty");
        assert_eq!(empty.status, 400);
        assert_eq!(empty.message, "Enter text and choose a saved voice.");

        let too_long = validate_generation(&"x".repeat(MAX_TEXT_LENGTH + 1), "voice-1", None, None)
            .expect_err("long text");
        assert_eq!(too_long.code, ErrorCode::InvalidInput);
        assert_eq!(too_long.status, 413);
        assert_eq!(too_long.message, "Text must be 50,000 characters or fewer.");

        let bad_temperature = validate_generation("Hello", "voice-1", Some(f64::NAN), None)
            .expect_err("nan temperature");
        assert_eq!(bad_temperature.status, 400);
        assert_eq!(
            bad_temperature.message,
            "Temperature must be between 0 and 2."
        );

        let high_temperature =
            validate_generation("Hello", "voice-1", Some(2.5), None).expect_err("high temperature");
        assert_eq!(
            high_temperature.message,
            "Temperature must be between 0 and 2."
        );

        let bad_noise =
            validate_generation("Hello", "voice-1", None, Some(-0.1)).expect_err("low noise");
        assert_eq!(bad_noise.message, "Noise clamp must be between 0 and 2.");
    }
}
