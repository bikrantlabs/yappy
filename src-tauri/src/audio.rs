use std::fmt;
use std::io::Cursor;

use rubato::audioadapter_buffers::owned::InterleavedOwned;
use rubato::{Fft, FixedSync, Resampler};
use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;

pub const TARGET_SAMPLE_RATE: u32 = 48_000;
pub const TARGET_CHANNELS: u16 = 1;
pub const TARGET_BITS_PER_SAMPLE: u16 = 16;
pub const MIN_SAMPLE_RATE: u32 = 8_000;
pub const MAX_SAMPLE_RATE: u32 = 192_000;

#[derive(Debug, Clone, PartialEq)]
pub struct MonoAudio {
    pub samples: Vec<f32>,
    pub sample_rate: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AudioError {
    UnsupportedFormat(String),
    DecodeFailed(String),
    UnsupportedSampleRate(u32),
    ResampleFailed(String),
    EncodeFailed(String),
}

impl fmt::Display for AudioError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnsupportedFormat(detail) => {
                write!(formatter, "unsupported audio format: {detail}")
            }
            Self::DecodeFailed(detail) => write!(formatter, "could not decode audio: {detail}"),
            Self::UnsupportedSampleRate(rate) => {
                write!(formatter, "unsupported sample rate: {rate} Hz")
            }
            Self::ResampleFailed(detail) => write!(formatter, "could not resample audio: {detail}"),
            Self::EncodeFailed(detail) => write!(formatter, "could not encode WAV: {detail}"),
        }
    }
}

impl std::error::Error for AudioError {}

pub fn decode_bytes(bytes: &[u8], extension: &str) -> Result<MonoAudio, AudioError> {
    let source = MediaSourceStream::new(Box::new(Cursor::new(bytes.to_vec())), Default::default());
    let mut hint = Hint::new();
    if !extension.trim().is_empty() {
        hint.with_extension(extension);
    }
    let mut format = symphonia::default::get_probe()
        .probe(
            &hint,
            source,
            FormatOptions::default(),
            MetadataOptions::default(),
        )
        .map_err(|error| AudioError::UnsupportedFormat(error.to_string()))?;

    let (track_id, codec_params) = {
        let track = format
            .default_track(TrackType::Audio)
            .ok_or_else(|| AudioError::UnsupportedFormat("no audio track found".to_string()))?;
        let params = track
            .codec_params
            .as_ref()
            .and_then(|params| params.audio())
            .ok_or_else(|| {
                AudioError::UnsupportedFormat("missing audio codec parameters".to_string())
            })?;
        (track.id, params.clone())
    };

    let mut decoder = symphonia::default::get_codecs()
        .make_audio_decoder(&codec_params, &AudioDecoderOptions::default())
        .map_err(|error| AudioError::UnsupportedFormat(error.to_string()))?;

    let mut mono = Vec::new();
    let mut sample_rate = codec_params.sample_rate;
    let mut decoded_packets = 0usize;
    loop {
        let packet = match format.next_packet() {
            Ok(Some(packet)) => packet,
            Ok(None) => break,
            Err(SymphoniaError::ResetRequired) => break,
            Err(error) => {
                if decoded_packets == 0 {
                    return Err(AudioError::DecodeFailed(error.to_string()));
                }
                break;
            }
        };
        if packet.track_id != track_id {
            continue;
        }
        match decoder.decode(&packet) {
            Ok(buffer) => {
                let channels = buffer.spec().channels().count();
                if channels == 0 {
                    continue;
                }
                let rate = buffer.spec().rate();
                if rate != 0 {
                    sample_rate = Some(rate);
                }
                let mut interleaved = Vec::new();
                buffer.copy_to_vec_interleaved::<f32>(&mut interleaved);
                let scale = 1.0 / channels as f32;
                for frame in interleaved.chunks_exact(channels) {
                    mono.push(frame.iter().sum::<f32>() * scale);
                }
                decoded_packets += 1;
            }
            Err(SymphoniaError::DecodeError(_)) | Err(SymphoniaError::IoError(_)) => continue,
            Err(error) => {
                if decoded_packets == 0 {
                    return Err(AudioError::DecodeFailed(error.to_string()));
                }
                break;
            }
        }
    }

    if mono.is_empty() {
        return Err(AudioError::DecodeFailed(
            "the file did not contain any audio samples".to_string(),
        ));
    }
    let sample_rate = sample_rate.ok_or_else(|| {
        AudioError::DecodeFailed("the audio sample rate could not be determined".to_string())
    })?;
    Ok(MonoAudio {
        samples: mono,
        sample_rate,
    })
}

pub fn resample_mono(
    samples: &[f32],
    from_rate: u32,
    to_rate: u32,
) -> Result<Vec<f32>, AudioError> {
    if !(MIN_SAMPLE_RATE..=MAX_SAMPLE_RATE).contains(&from_rate) {
        return Err(AudioError::UnsupportedSampleRate(from_rate));
    }
    if !(MIN_SAMPLE_RATE..=MAX_SAMPLE_RATE).contains(&to_rate) {
        return Err(AudioError::UnsupportedSampleRate(to_rate));
    }
    if samples.is_empty() {
        return Ok(Vec::new());
    }
    if from_rate == to_rate {
        return Ok(samples.to_vec());
    }

    let input = InterleavedOwned::new_from(samples.to_vec(), 1, samples.len())
        .map_err(|error| AudioError::ResampleFailed(error.to_string()))?;
    let mut resampler = Fft::<f32>::new(
        from_rate as usize,
        to_rate as usize,
        1024,
        1,
        FixedSync::Both,
    )
    .map_err(|error| AudioError::ResampleFailed(error.to_string()))?;
    let output = resampler
        .process_all(&input, samples.len(), None)
        .map_err(|error| AudioError::ResampleFailed(error.to_string()))?;
    Ok(output.take_data())
}

pub fn normalize(samples: Vec<f32>, sample_rate: u32) -> Result<Vec<f32>, AudioError> {
    resample_mono(&samples, sample_rate, TARGET_SAMPLE_RATE)
}

pub fn encode_wav_48k_mono(samples: &[f32]) -> Result<Vec<u8>, AudioError> {
    let spec = hound::WavSpec {
        channels: TARGET_CHANNELS,
        sample_rate: TARGET_SAMPLE_RATE,
        bits_per_sample: TARGET_BITS_PER_SAMPLE,
        sample_format: hound::SampleFormat::Int,
    };
    let mut cursor = Cursor::new(Vec::new());
    {
        let mut writer = hound::WavWriter::new(&mut cursor, spec)
            .map_err(|error| AudioError::EncodeFailed(error.to_string()))?;
        for &sample in samples {
            let clamped = if sample.is_finite() {
                sample.clamp(-1.0, 1.0)
            } else {
                0.0
            };
            let value = (clamped * i16::MAX as f32).round() as i16;
            writer
                .write_sample(value)
                .map_err(|error| AudioError::EncodeFailed(error.to_string()))?;
        }
        writer
            .finalize()
            .map_err(|error| AudioError::EncodeFailed(error.to_string()))?;
    }
    Ok(cursor.into_inner())
}

pub fn samples_from_le_bytes(bytes: &[u8]) -> Result<Vec<f32>, AudioError> {
    if bytes.is_empty() {
        return Err(AudioError::DecodeFailed(
            "recording contained no audio".to_string(),
        ));
    }
    if !bytes.len().is_multiple_of(4) {
        return Err(AudioError::DecodeFailed(
            "recording audio was not aligned to 32-bit samples".to_string(),
        ));
    }
    Ok(bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|chunk| f32::from_le_bytes(*chunk))
        .collect())
}

#[cfg(test)]
pub fn samples_to_le_bytes(samples: &[f32]) -> Vec<u8> {
    samples
        .iter()
        .flat_map(|sample| sample.to_le_bytes())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::PI;
    use std::io::Cursor;

    fn sine(sample_rate: u32, duration_secs: f32, frequency: f32) -> Vec<f32> {
        let count = (sample_rate as f32 * duration_secs) as usize;
        (0..count)
            .map(|index| (2.0 * PI * frequency * index as f32 / sample_rate as f32).sin() * 0.5)
            .collect()
    }

    fn write_wav(samples: &[f32], sample_rate: u32, channels: u16) -> Vec<u8> {
        let spec = hound::WavSpec {
            channels,
            sample_rate,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut cursor = Cursor::new(Vec::new());
        {
            let mut writer = hound::WavWriter::new(&mut cursor, spec).expect("wav writer");
            for sample in samples {
                writer
                    .write_sample((sample.clamp(-1.0, 1.0) * i16::MAX as f32) as i16)
                    .expect("write sample");
            }
            writer.finalize().expect("finalize");
        }
        cursor.into_inner()
    }

    #[test]
    fn decodes_wav_and_downmixes_stereo_to_mono() {
        let mut interleaved = Vec::new();
        for _ in 0..1000 {
            interleaved.push(0.5);
            interleaved.push(-0.5);
        }
        let wav = write_wav(&interleaved, 24_000, 2);
        let decoded = decode_bytes(&wav, "wav").expect("decode wav");
        assert_eq!(decoded.sample_rate, 24_000);
        assert_eq!(decoded.samples.len(), 1000);
        for sample in decoded.samples {
            assert!(sample.abs() < 0.001, "expected mono average, got {sample}");
        }
    }

    #[test]
    fn decodes_mp3_fixture_and_resamples_to_48k() {
        let mp3 = include_bytes!("../tests/fixtures/tone-44k.mp3");
        let decoded = decode_bytes(mp3, "mp3").expect("decode mp3");
        assert_eq!(decoded.sample_rate, 44_100);
        assert!(decoded.samples.len() > 20_000);
        let normalized = normalize(decoded.samples, decoded.sample_rate).expect("normalize");
        assert!((normalized.len() as i64 - 24_000).abs() <= 2);
        assert!(normalized.iter().any(|sample| sample.abs() > 0.05));
    }

    #[test]
    fn resamples_44k_to_48k_preserves_duration() {
        let input = sine(44_100, 1.0, 440.0);
        let output = resample_mono(&input, 44_100, 48_000).expect("resample");
        assert!((output.len() as i64 - 48_000).abs() <= 2);
        assert!(output.iter().any(|sample| sample.abs() > 0.1));
    }

    #[test]
    fn encodes_48k_mono_16bit_wav() {
        let samples = vec![0.0, 0.5, -0.5, 2.0, -2.0];
        let wav = encode_wav_48k_mono(&samples).expect("encode");
        let mut reader = hound::WavReader::new(Cursor::new(wav)).expect("read wav");
        let spec = reader.spec();
        assert_eq!(spec.channels, 1);
        assert_eq!(spec.sample_rate, 48_000);
        assert_eq!(spec.bits_per_sample, 16);
        assert_eq!(spec.sample_format, hound::SampleFormat::Int);
        let decoded: Vec<i16> = reader
            .samples::<i16>()
            .map(|sample| sample.unwrap())
            .collect();
        assert_eq!(decoded.len(), 5);
        assert_eq!(decoded[0], 0);
        assert!((decoded[1] as i32 - (0.5 * i16::MAX as f32) as i32).abs() <= 1);
        assert!((decoded[2] as i32 - (-0.5 * i16::MAX as f32) as i32).abs() <= 1);
        assert_eq!(decoded[3], i16::MAX);
        assert_eq!(decoded[4], -i16::MAX);
    }

    #[test]
    fn parses_little_endian_f32_pcm() {
        let samples = vec![-0.75, 0.0, 0.25, 1.0];
        let bytes = samples_to_le_bytes(&samples);
        assert_eq!(samples_from_le_bytes(&bytes).expect("parse"), samples);
        assert!(samples_from_le_bytes(&[]).is_err());
        assert!(samples_from_le_bytes(&[0, 1, 2]).is_err());
    }
}
