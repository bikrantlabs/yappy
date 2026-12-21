use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use chrono::Utc;
use serde_json::json;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::audio;
use crate::cleanup::{NoopVoiceCleanup, VoiceCleanup};
use crate::db::{self, GenerationDto, GenerationRecord, VoiceDto, VoiceRecord};
use crate::error::AppError;
use crate::runner::{self, PocketTtsRunner, SystemRunner};
use crate::{logger, paths, validation};

pub struct TtsService {
    data_dir: PathBuf,
    cli_path: PathBuf,
    runner: Arc<dyn PocketTtsRunner>,
    timeout: Duration,
    cleanup: Arc<dyn VoiceCleanup>,
}

pub struct GenerateInput {
    pub text: String,
    pub voice_id: String,
    pub temperature: Option<f64>,
    pub noise_clamp: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreviewResult {
    pub path: PathBuf,
    pub cached: bool,
    pub bytes: u64,
}

#[derive(Clone, Copy)]
struct SynthesisSettings {
    temperature: f64,
    noise_clamp: f64,
}

impl TtsService {
    pub fn new(data_dir: PathBuf, cli_path: PathBuf) -> Self {
        Self {
            data_dir,
            cli_path,
            runner: Arc::new(SystemRunner),
            timeout: runner::DEFAULT_TTS_TIMEOUT,
            cleanup: Arc::new(NoopVoiceCleanup),
        }
    }

    #[cfg(test)]
    pub fn with_runner(
        data_dir: PathBuf,
        cli_path: PathBuf,
        runner: Arc<dyn PocketTtsRunner>,
        timeout: Duration,
    ) -> Self {
        Self {
            data_dir,
            cli_path,
            runner,
            timeout,
            cleanup: Arc::new(NoopVoiceCleanup),
        }
    }

    #[cfg(test)]
    pub fn with_cleanup(mut self, cleanup: Arc<dyn VoiceCleanup>) -> Self {
        self.cleanup = cleanup;
        self
    }

    pub fn preview_cache_path(data_dir: &Path, voice_id: &str) -> PathBuf {
        let digest = Sha256::digest(voice_id.as_bytes());
        let hash: String = digest.iter().map(|byte| format!("{byte:02x}")).collect();
        paths::previews_dir(data_dir).join(format!("{hash}.wav"))
    }

    pub fn add_voice(&self, name: &str, source_path: &Path) -> Result<VoiceDto, AppError> {
        let metadata = fs::metadata(source_path).map_err(|error| {
            AppError::invalid_input(format!("Could not read that file: {error}"))
        })?;
        if !metadata.is_file() {
            return Err(AppError::invalid_input("Choose an audio file."));
        }
        if metadata.len() > validation::MAX_UPLOAD_BYTES {
            return Err(AppError::upload_too_large());
        }
        let bytes = fs::read(source_path)
            .map_err(|_| AppError::invalid_input("Could not read the uploaded audio file."))?;
        let file_name = source_path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("voice");
        let validated = validation::validate_voice_upload(name, file_name, bytes.len() as u64)?;
        logger::info(
            "voice_upload_received",
            None,
            &[
                ("voiceName", json!(validated.name)),
                ("extension", json!(validated.extension)),
                ("bytes", json!(bytes.len())),
            ],
        );

        let normalized = audio::decode_bytes(&bytes, &validated.extension)
            .and_then(|decoded| audio::normalize(decoded.samples, decoded.sample_rate));
        let (source_file_name, source_bytes) = match normalized {
            Ok(mut samples) => {
                self.run_cleanup(&mut samples);
                logger::info(
                    "voice_normalized",
                    None,
                    &[
                        ("source", json!("upload")),
                        ("sampleRate", json!(audio::TARGET_SAMPLE_RATE)),
                        ("sampleCount", json!(samples.len())),
                    ],
                );
                match audio::encode_wav_48k_mono(&samples) {
                    Ok(wav_bytes) => ("source.wav".to_string(), wav_bytes),
                    Err(error) => {
                        logger::warn(
                            "voice_normalization_skipped",
                            Some(&error.to_string()),
                            &[("reason", json!("encode_failed"))],
                        );
                        (format!("source.{}", validated.extension), bytes.to_vec())
                    }
                }
            }
            Err(error) => {
                logger::warn(
                    "voice_normalization_skipped",
                    Some(&error.to_string()),
                    &[("reason", json!("decode_failed"))],
                );
                (format!("source.{}", validated.extension), bytes.to_vec())
            }
        };

        self.store_voice(&validated.name, &source_file_name, &source_bytes)
    }

    pub fn add_recorded_voice(
        &self,
        name: &str,
        samples: &[f32],
        sample_rate: u32,
    ) -> Result<VoiceDto, AppError> {
        let name = validation::validate_voice_name(name)?;
        if samples.iter().any(|sample| !sample.is_finite()) {
            return Err(AppError::invalid_input(
                "The recording contained invalid audio samples.",
            ));
        }
        validation::validate_recording(sample_rate, samples.len())?;
        logger::info(
            "voice_recording_received",
            None,
            &[
                ("voiceName", json!(name)),
                ("sampleRate", json!(sample_rate)),
                ("sampleCount", json!(samples.len())),
            ],
        );

        let mut normalized = audio::resample_mono(samples, sample_rate, audio::TARGET_SAMPLE_RATE)
            .map_err(|error| AppError::invalid_input(error.to_string()))?;
        self.run_cleanup(&mut normalized);
        logger::info(
            "voice_normalized",
            None,
            &[
                ("source", json!("recording")),
                ("sampleRate", json!(audio::TARGET_SAMPLE_RATE)),
                ("sampleCount", json!(normalized.len())),
            ],
        );
        let wav_bytes = audio::encode_wav_48k_mono(&normalized)
            .map_err(|error| AppError::internal(error.to_string()))?;
        self.store_voice(&name, "source.wav", &wav_bytes)
    }

    fn run_cleanup(&self, samples: &mut Vec<f32>) {
        match self.cleanup.cleanup(samples) {
            Ok(()) => logger::info(
                "voice_cleanup_completed",
                None,
                &[("sampleCount", json!(samples.len()))],
            ),
            Err(detail) => logger::warn(
                "voice_cleanup_skipped",
                Some(&detail),
                &[("reason", json!("cleanup_failed"))],
            ),
        }
    }

    fn store_voice(
        &self,
        name: &str,
        source_file_name: &str,
        source_bytes: &[u8],
    ) -> Result<VoiceDto, AppError> {
        let voices_root = paths::voices_dir(&self.data_dir);
        paths::ensure_storage_dir(&self.data_dir, &voices_root)?;
        let id = Uuid::new_v4().to_string();
        let voice_dir = voices_root.join(&id);

        let result = (|| -> Result<VoiceDto, AppError> {
            paths::ensure_private_dir(
                &voice_dir,
                "Yappy storage directories cannot be symbolic links.",
            )?;
            let source_target = voice_dir.join(source_file_name);
            write_new_private_file(&source_target, source_bytes)?;
            let tensor_target = voice_dir.join("voice.safetensors");
            let args = runner::export_voice_args(&source_target, &tensor_target);
            let env = runner::model_cache_env(&self.data_dir);
            self.runner
                .run(&self.cli_path, &args, &env, self.timeout)
                .map_err(|_| {
                    AppError::pocket_tts_failed(
                        "Yappy could not prepare this voice. Check that the audio file is readable.",
                    )
                })?;
            if !is_non_empty_file(&tensor_target) {
                return Err(AppError::pocket_tts_failed(
                    "Yappy could not prepare this voice. Check that the audio file is readable.",
                ));
            }
            paths::set_private_file_permissions(&tensor_target)?;

            let created_at = now_millis();
            let record = VoiceRecord {
                id: id.clone(),
                name: name.to_string(),
                source_path: source_target.to_string_lossy().into_owned(),
                tensor_path: tensor_target.to_string_lossy().into_owned(),
                created_at,
            };
            let connection = db::open(&self.data_dir)?;
            db::insert_voice(&connection, &record)?;
            logger::info(
                "voice_stored",
                None,
                &[
                    ("voiceId", json!(id)),
                    ("sourceFile", json!(source_file_name)),
                    ("bytes", json!(source_bytes.len())),
                ],
            );
            Ok(VoiceDto {
                id,
                name: name.to_string(),
                created_at,
            })
        })();

        if result.is_err() {
            let _ = remove_path_within(&voices_root, &voice_dir);
        }
        result
    }

    pub fn preview_voice(&self, voice_id: &str) -> Result<PreviewResult, AppError> {
        let normalized_voice_id = voice_id.trim();
        if normalized_voice_id.is_empty() {
            return Err(AppError::invalid_input("Choose a saved voice to preview."));
        }

        let connection = db::open(&self.data_dir)?;
        let voice = db::find_voice(&connection, normalized_voice_id)?
            .ok_or_else(AppError::voice_not_found)?;
        require_synthesizable_voice(&voice)?;

        let previews_root = paths::previews_dir(&self.data_dir);
        paths::ensure_storage_dir(&self.data_dir, &previews_root)?;
        let cache_path = Self::preview_cache_path(&self.data_dir, &voice.id);

        match fs::symlink_metadata(&cache_path) {
            Ok(metadata) if metadata.file_type().is_symlink() => {
                fs::remove_file(&cache_path)?;
            }
            Ok(metadata) if metadata.is_file() && metadata.len() > 0 => {
                return Ok(PreviewResult {
                    path: cache_path,
                    cached: true,
                    bytes: metadata.len(),
                });
            }
            Ok(metadata) if metadata.is_file() => {
                fs::remove_file(&cache_path)?;
            }
            Ok(_) => {
                return Err(AppError::internal(format!(
                    "{} is not a file.",
                    cache_path.display()
                )));
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }

        let temporary_path = previews_root.join(format!("pending-{}.wav", Uuid::new_v4()));
        let preview_text = format!("Hi! I'm {}. This is what I sound like.", voice.name);
        let settings = SynthesisSettings {
            temperature: validation::DEFAULT_TEMPERATURE,
            noise_clamp: validation::DEFAULT_NOISE_CLAMP,
        };
        let outcome = (|| -> Result<(), AppError> {
            self.synthesize(&voice, &preview_text, &temporary_path, settings)?;
            fs::rename(&temporary_path, &cache_path)?;
            Ok(())
        })();

        if outcome.is_err() {
            let _ = remove_file_if_exists(&temporary_path);
            return Err(AppError::pocket_tts_failed(
                "Voice preview failed. Try again in a moment.",
            ));
        }

        let bytes = fs::metadata(&cache_path).map(|m| m.len()).unwrap_or(0);
        Ok(PreviewResult {
            path: cache_path,
            cached: false,
            bytes,
        })
    }

    pub fn generate(&self, input: GenerateInput) -> Result<GenerationDto, AppError> {
        let validated = validation::validate_generation(
            &input.text,
            &input.voice_id,
            input.temperature,
            input.noise_clamp,
        )?;
        let connection = db::open(&self.data_dir)?;
        let voice = db::find_voice(&connection, &validated.voice_id)?
            .ok_or_else(AppError::voice_not_found)?;
        require_synthesizable_voice(&voice)?;

        let outputs_root = paths::outputs_dir(&self.data_dir);
        paths::ensure_storage_dir(&self.data_dir, &outputs_root)?;
        let id = Uuid::new_v4().to_string();
        let output_path = outputs_root.join(format!("{id}.wav"));
        let settings = SynthesisSettings {
            temperature: validated.temperature,
            noise_clamp: validated.noise_clamp,
        };

        let result = (|| -> Result<GenerationDto, AppError> {
            self.synthesize(&voice, &validated.text, &output_path, settings)
                .map_err(|_| {
                    AppError::pocket_tts_failed(
                        "Speech generation failed. Check the text and try again.",
                    )
                })?;

            let created_at = now_millis();
            let record = GenerationRecord {
                id: id.clone(),
                text: validated.text.clone(),
                voice_id: voice.id.clone(),
                voice_name: voice.name.clone(),
                output_path: output_path.to_string_lossy().into_owned(),
                created_at,
            };
            db::insert_generation(&connection, &record)?;
            Ok(GenerationDto {
                id,
                text: validated.text,
                voice_id: voice.id,
                voice_name: voice.name,
                created_at,
                audio_path: output_path.to_string_lossy().into_owned(),
            })
        })();

        if result.is_err() {
            let _ = remove_file_within(&outputs_root, &output_path);
        }
        result
    }

    pub fn delete_generation(&self, id: &str) -> Result<(), AppError> {
        let connection = db::open(&self.data_dir)?;
        let generation =
            db::find_generation(&connection, id)?.ok_or_else(AppError::generation_not_found)?;
        if !db::delete_generation(&connection, id)? {
            return Err(AppError::generation_not_found());
        }
        let outputs_root = paths::outputs_dir(&self.data_dir);
        remove_file_within(&outputs_root, Path::new(&generation.output_path))?;
        Ok(())
    }

    pub fn save_generation(&self, id: &str, destination: &Path) -> Result<(), AppError> {
        let connection = db::open(&self.data_dir)?;
        let generation =
            db::find_generation(&connection, id)?.ok_or_else(AppError::generation_not_found)?;
        let outputs_root = paths::outputs_dir(&self.data_dir);
        let source = Path::new(&generation.output_path);
        if !paths::is_within_dir(&outputs_root, source) {
            return Err(AppError::generation_not_found());
        }
        match fs::symlink_metadata(source) {
            Ok(metadata)
                if metadata.file_type().is_symlink()
                    || !metadata.is_file()
                    || metadata.len() == 0 =>
            {
                return Err(AppError::generation_not_found());
            }
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Err(AppError::generation_not_found());
            }
            Err(error) => return Err(error.into()),
        }
        match fs::symlink_metadata(destination) {
            Ok(metadata) if metadata.file_type().is_symlink() => {
                return Err(AppError::invalid_input("Choose a different save location."));
            }
            Ok(metadata) if metadata.is_dir() => {
                return Err(AppError::invalid_input(
                    "Choose a file name to save the audio.",
                ));
            }
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }
        fs::copy(source, destination).map_err(|_| {
            AppError::invalid_input("Could not save the audio file to that location.")
        })?;
        Ok(())
    }

    pub fn delete_voice(&self, id: &str) -> Result<(), AppError> {
        let connection = db::open(&self.data_dir)?;
        let voice = db::find_voice(&connection, id)?.ok_or_else(AppError::voice_not_found)?;
        if voice.source_path.starts_with("preset:") {
            return Err(AppError::invalid_input("Preset voices cannot be deleted."));
        }
        if !db::delete_voice(&connection, id)? {
            return Err(AppError::voice_not_found());
        }

        let voices_root = paths::voices_dir(&self.data_dir);
        let voice_dir = voices_root.join(&voice.id);
        remove_path_within(&voices_root, &voice_dir)?;
        let previews_root = paths::previews_dir(&self.data_dir);
        let cache_path = Self::preview_cache_path(&self.data_dir, &voice.id);
        if paths::is_within_dir(&previews_root, &cache_path) {
            remove_file_if_exists(&cache_path)?;
        }
        Ok(())
    }

    fn synthesize(
        &self,
        voice: &VoiceRecord,
        text: &str,
        output_path: &Path,
        settings: SynthesisSettings,
    ) -> Result<(), AppError> {
        let is_preset = voice.source_path.starts_with("preset:");
        let preferred_voice = if is_preset {
            voice
                .source_path
                .strip_prefix("preset:")
                .unwrap_or(&voice.source_path)
                .to_string()
        } else {
            voice.tensor_path.clone()
        };

        let args = runner::generate_args(
            text,
            &preferred_voice,
            output_path,
            settings.temperature,
            settings.noise_clamp,
        );
        let env = runner::model_cache_env(&self.data_dir);
        match self.runner.run(&self.cli_path, &args, &env, self.timeout) {
            Ok(()) => {}
            Err(error) if !is_preset && runner::is_tensor_format_error(&error) => {
                let _ = remove_file_if_exists(output_path);
                let args = runner::generate_args(
                    text,
                    &voice.source_path,
                    output_path,
                    settings.temperature,
                    settings.noise_clamp,
                );
                self.runner
                    .run(&self.cli_path, &args, &env, self.timeout)
                    .map_err(|_| AppError::pocket_tts_failed("Speech generation failed."))?;
            }
            Err(_) => {
                return Err(AppError::pocket_tts_failed("Speech generation failed."));
            }
        }

        if !is_non_empty_file(output_path) {
            return Err(AppError::pocket_tts_failed(
                "Speech generation produced no audio file.",
            ));
        }
        Ok(())
    }
}

fn now_millis() -> i64 {
    Utc::now().timestamp_millis()
}

fn require_synthesizable_voice(voice: &VoiceRecord) -> Result<(), AppError> {
    if voice.source_path.starts_with("preset:") {
        return Ok(());
    }
    if !is_non_empty_file(Path::new(&voice.tensor_path)) {
        return Err(AppError::voice_export_missing());
    }
    Ok(())
}

fn is_non_empty_file(path: &Path) -> bool {
    match fs::symlink_metadata(path) {
        Ok(metadata) => {
            !metadata.file_type().is_symlink() && metadata.is_file() && metadata.len() > 0
        }
        Err(_) => false,
    }
}

fn write_new_private_file(path: &Path, bytes: &[u8]) -> Result<(), AppError> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(path)?;
    file.write_all(bytes)?;
    file.flush()?;
    paths::set_private_file_permissions(path)?;
    Ok(())
}

fn remove_file_if_exists(path: &Path) -> Result<(), AppError> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_dir() && !metadata.file_type().is_symlink() => Ok(()),
        Ok(_) => match fs::remove_file(path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.into()),
        },
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.into()),
    }
}

fn remove_file_within(root: &Path, target: &Path) -> Result<(), AppError> {
    if !paths::is_within_dir(root, target) {
        return Ok(());
    }
    remove_file_if_exists(target)
}

fn remove_path_within(root: &Path, target: &Path) -> Result<(), AppError> {
    if !paths::is_within_dir(root, target) {
        return Ok(());
    }
    match fs::symlink_metadata(target) {
        Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_dir() => {
            fs::remove_file(target)?;
        }
        Ok(_) => {
            fs::remove_dir_all(target)?;
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error.into()),
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use crate::error::ErrorCode;
    use crate::runner::{PocketTtsRunner, RunnerError};
    use std::ffi::OsString;
    use std::sync::{Arc, Mutex};

    #[derive(Debug, Clone)]
    struct Call {
        executable: PathBuf,
        args: Vec<String>,
        env: Vec<(OsString, OsString)>,
    }

    type SharedCalls = Arc<Mutex<Vec<Call>>>;
    type RunnerBehavior = Box<dyn Fn(&[String]) -> Result<(), RunnerError> + Send + Sync>;

    struct FakeRunner {
        calls: SharedCalls,
        behavior: RunnerBehavior,
    }

    impl PocketTtsRunner for FakeRunner {
        fn run(
            &self,
            executable: &Path,
            args: &[String],
            env: &[(OsString, OsString)],
            _timeout: Duration,
        ) -> Result<(), RunnerError> {
            self.calls.lock().expect("calls lock").push(Call {
                executable: executable.to_path_buf(),
                args: args.to_vec(),
                env: env.to_vec(),
            });
            (self.behavior)(args)
        }
    }

    fn fake_runner(
        behavior: impl Fn(&[String]) -> Result<(), RunnerError> + Send + Sync + 'static,
    ) -> (Arc<dyn PocketTtsRunner>, SharedCalls) {
        let calls: SharedCalls = Arc::new(Mutex::new(Vec::new()));
        let runner = Arc::new(FakeRunner {
            calls: calls.clone(),
            behavior: Box::new(behavior),
        });
        (runner, calls)
    }

    fn arg_after<'a>(args: &'a [String], flag: &str) -> &'a str {
        let index = args
            .iter()
            .position(|arg| arg == flag)
            .expect("flag present");
        &args[index + 1]
    }

    fn working_runner() -> (Arc<dyn PocketTtsRunner>, SharedCalls) {
        fake_runner(|args| {
            if args[0] == "export-voice" {
                fs::write(&args[2], b"safe-tensor")
                    .map_err(|error| RunnerError::new(error.to_string(), ""))?;
                return Ok(());
            }
            let output = arg_after(args, "--output-path");
            fs::write(output, b"wave-audio")
                .map_err(|error| RunnerError::new(error.to_string(), ""))?;
            Ok(())
        })
    }

    fn make_service() -> (tempfile::TempDir, TtsService, SharedCalls) {
        let data = tempfile::tempdir().expect("data dir");
        let (runner, calls) = working_runner();
        let service = TtsService::with_runner(
            data.path().to_path_buf(),
            PathBuf::from("/test/pocket-tts"),
            runner,
            Duration::from_secs(5),
        );
        (data, service, calls)
    }

    fn make_source(name: &str, bytes: &[u8]) -> (tempfile::TempDir, PathBuf) {
        let directory = tempfile::tempdir().expect("source dir");
        let path = directory.path().join(name);
        fs::write(&path, bytes).expect("source file");
        (directory, path)
    }

    fn add_upload(service: &TtsService) -> VoiceDto {
        let (_directory, source) = make_source("voice.wav", b"reference-audio");
        service
            .add_voice("My reference voice", &source)
            .expect("add voice")
    }

    fn sine_samples(sample_rate: u32, duration_secs: f32, frequency: f32) -> Vec<f32> {
        let count = (sample_rate as f32 * duration_secs) as usize;
        (0..count)
            .map(|index| {
                (2.0 * std::f32::consts::PI * frequency * index as f32 / sample_rate as f32).sin()
                    * 0.5
            })
            .collect()
    }

    fn wav_bytes(samples: &[f32], sample_rate: u32, channels: u16) -> Vec<u8> {
        let spec = hound::WavSpec {
            channels,
            sample_rate,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut cursor = std::io::Cursor::new(Vec::new());
        {
            let mut writer = hound::WavWriter::new(&mut cursor, spec).expect("wav writer");
            for sample in samples {
                writer
                    .write_sample((sample.clamp(-1.0, 1.0) * i16::MAX as f32).round() as i16)
                    .expect("write sample");
            }
            writer.finalize().expect("finalize");
        }
        cursor.into_inner()
    }

    type CleanupBehavior = Box<dyn Fn(&mut Vec<f32>) -> Result<(), String> + Send + Sync>;

    struct FakeCleanup {
        calls: Arc<Mutex<usize>>,
        behavior: CleanupBehavior,
    }

    impl VoiceCleanup for FakeCleanup {
        fn cleanup(&self, samples: &mut Vec<f32>) -> Result<(), String> {
            *self.calls.lock().expect("cleanup calls") += 1;
            (self.behavior)(samples)
        }
    }

    fn fake_cleanup(
        behavior: impl Fn(&mut Vec<f32>) -> Result<(), String> + Send + Sync + 'static,
    ) -> (Arc<dyn VoiceCleanup>, Arc<Mutex<usize>>) {
        let calls = Arc::new(Mutex::new(0usize));
        let cleanup = Arc::new(FakeCleanup {
            calls: calls.clone(),
            behavior: Box::new(behavior),
        });
        (cleanup, calls)
    }

    #[test]
    fn add_voice_normalizes_valid_wav_to_48k_mono_source() {
        let data = tempfile::tempdir().expect("data dir");
        let (runner, calls) = working_runner();
        let service = TtsService::with_runner(
            data.path().to_path_buf(),
            PathBuf::from("/test/pocket-tts"),
            runner,
            Duration::from_secs(5),
        );
        let (_source_dir, source) = make_source(
            "clip.wav",
            &wav_bytes(&sine_samples(24_000, 0.5, 220.0), 24_000, 1),
        );

        let voice = service.add_voice("Normalized", &source).expect("add voice");
        let connection = db::open(data.path()).expect("open db");
        let record = db::find_voice(&connection, &voice.id)
            .expect("find voice")
            .expect("voice record");
        assert!(record.source_path.ends_with("source.wav"));
        let mut reader = hound::WavReader::open(&record.source_path).expect("read wav");
        let spec = reader.spec();
        assert_eq!(spec.channels, 1);
        assert_eq!(spec.sample_rate, 48_000);
        assert_eq!(spec.bits_per_sample, 16);
        assert_eq!(spec.sample_format, hound::SampleFormat::Int);
        let samples: Vec<i16> = reader
            .samples::<i16>()
            .map(|s| s.expect("sample"))
            .collect();
        assert!((samples.len() as i64 - 24_000).abs() <= 2);
        assert!(samples.iter().any(|sample| sample.unsigned_abs() > 1_000));
        let recorded = calls.lock().expect("calls lock");
        assert_eq!(recorded.len(), 1);
        assert_eq!(recorded[0].args[1], record.source_path);
    }

    #[test]
    fn add_voice_runs_cleanup_stage_on_normalized_audio() {
        let data = tempfile::tempdir().expect("data dir");
        let (runner, _calls) = working_runner();
        let (cleanup, cleanup_calls) = fake_cleanup(|samples| {
            samples.fill(0.25);
            Ok(())
        });
        let service = TtsService::with_runner(
            data.path().to_path_buf(),
            PathBuf::from("/test/pocket-tts"),
            runner,
            Duration::from_secs(5),
        )
        .with_cleanup(cleanup);
        let (_source_dir, source) = make_source(
            "clip.wav",
            &wav_bytes(&sine_samples(24_000, 0.5, 220.0), 24_000, 1),
        );

        let voice = service.add_voice("Cleaned", &source).expect("add voice");
        assert_eq!(*cleanup_calls.lock().expect("cleanup calls"), 1);
        let connection = db::open(data.path()).expect("open db");
        let record = db::find_voice(&connection, &voice.id)
            .expect("find voice")
            .expect("voice record");
        let mut reader = hound::WavReader::open(&record.source_path).expect("read wav");
        let expected = (0.25 * i16::MAX as f32).round() as i16;
        let samples: Vec<i16> = reader
            .samples::<i16>()
            .map(|s| s.expect("sample"))
            .collect();
        assert!(!samples.is_empty());
        for sample in samples {
            assert!((sample as i32 - expected as i32).abs() <= 1);
        }
    }

    #[test]
    fn add_voice_falls_back_when_normalization_or_cleanup_fails() {
        let data = tempfile::tempdir().expect("data dir");
        let (runner, _calls) = working_runner();
        let (cleanup, cleanup_calls) = fake_cleanup(|_| Ok(()));
        let service = TtsService::with_runner(
            data.path().to_path_buf(),
            PathBuf::from("/test/pocket-tts"),
            runner.clone(),
            Duration::from_secs(5),
        )
        .with_cleanup(cleanup);
        let (_source_dir, source) = make_source("clip.wav", b"not real audio");
        let voice = service
            .add_voice("Fallback", &source)
            .expect("fallback voice");
        assert_eq!(*cleanup_calls.lock().expect("cleanup calls"), 0);
        let connection = db::open(data.path()).expect("open db");
        let record = db::find_voice(&connection, &voice.id)
            .expect("find voice")
            .expect("voice record");
        assert!(record.source_path.ends_with("source.wav"));
        assert_eq!(
            fs::read(&record.source_path).expect("source"),
            b"not real audio"
        );

        let data = tempfile::tempdir().expect("data dir");
        let (runner, _calls) = working_runner();
        let (cleanup, cleanup_calls) = fake_cleanup(|_| Err("model unavailable".to_string()));
        let service = TtsService::with_runner(
            data.path().to_path_buf(),
            PathBuf::from("/test/pocket-tts"),
            runner,
            Duration::from_secs(5),
        )
        .with_cleanup(cleanup);
        let (_source_dir, source) = make_source(
            "clip.wav",
            &wav_bytes(&sine_samples(24_000, 0.5, 220.0), 24_000, 1),
        );
        let voice = service
            .add_voice("Cleanup failed", &source)
            .expect("uncleaned voice");
        assert_eq!(*cleanup_calls.lock().expect("cleanup calls"), 1);
        let connection = db::open(data.path()).expect("open db");
        let record = db::find_voice(&connection, &voice.id)
            .expect("find voice")
            .expect("voice record");
        let reader = hound::WavReader::open(&record.source_path).expect("read wav");
        assert_eq!(reader.spec().sample_rate, 48_000);
        assert_eq!(reader.spec().channels, 1);
    }

    #[test]
    fn add_recorded_voice_normalizes_and_saves() {
        let (data, service, calls) = make_service();
        let samples = sine_samples(24_000, 10.0, 220.0);

        let voice = service
            .add_recorded_voice("  Recorded host  ", &samples, 24_000)
            .expect("recorded voice");
        assert_eq!(voice.name, "Recorded host");
        let connection = db::open(data.path()).expect("open db");
        let record = db::find_voice(&connection, &voice.id)
            .expect("find voice")
            .expect("voice record");
        assert!(record.source_path.ends_with("source.wav"));
        let mut reader = hound::WavReader::open(&record.source_path).expect("read wav");
        let spec = reader.spec();
        assert_eq!(spec.channels, 1);
        assert_eq!(spec.sample_rate, 48_000);
        assert_eq!(spec.bits_per_sample, 16);
        let saved: Vec<i16> = reader
            .samples::<i16>()
            .map(|s| s.expect("sample"))
            .collect();
        assert!((saved.len() as i64 - 480_000).abs() <= 2);
        assert!(saved.iter().any(|sample| sample.unsigned_abs() > 1_000));

        let recorded = calls.lock().expect("calls lock");
        assert_eq!(recorded.len(), 1);
        assert_eq!(recorded[0].args[0], "export-voice");
        assert_eq!(recorded[0].args[1], record.source_path);
        assert_eq!(db::list_voices(&connection).expect("voices"), vec![voice]);
    }

    #[test]
    fn add_recorded_voice_validates_name_length_and_sample_bounds() {
        let (data, service, calls) = make_service();
        let valid = sine_samples(24_000, 10.0, 220.0);

        let empty_name = service
            .add_recorded_voice("   ", &valid, 24_000)
            .expect_err("empty name");
        assert_eq!(empty_name.code, ErrorCode::InvalidInput);
        assert_eq!(
            empty_name.message,
            "Voice names must be between 1 and 80 characters."
        );

        let too_short = service
            .add_recorded_voice("Short", &valid[..239_999], 24_000)
            .expect_err("short");
        assert_eq!(too_short.code, ErrorCode::InvalidInput);
        assert_eq!(too_short.message, "Record at least 10 seconds of audio.");

        let too_long_samples = vec![0.0_f32; 8_000 * 60 + 1];
        let too_long = service
            .add_recorded_voice("Long", &too_long_samples, 8_000)
            .expect_err("long");
        assert_eq!(too_long.code, ErrorCode::InvalidInput);
        assert_eq!(too_long.message, "Recordings must be 1 minute or shorter.");

        let bad_rate = service
            .add_recorded_voice("Rate", &valid, 1_000)
            .expect_err("bad rate");
        assert_eq!(bad_rate.code, ErrorCode::InvalidInput);
        assert_eq!(
            bad_rate.message,
            "The microphone sample rate is not supported."
        );

        let mut invalid = valid.clone();
        invalid[10] = f32::NAN;
        let nan = service
            .add_recorded_voice("NaN", &invalid, 24_000)
            .expect_err("nan");
        assert_eq!(nan.code, ErrorCode::InvalidInput);
        assert_eq!(
            nan.message,
            "The recording contained invalid audio samples."
        );

        assert!(calls.lock().expect("calls lock").is_empty());
        assert_eq!(
            fs::read_dir(paths::voices_dir(data.path()))
                .map(|entries| entries.count())
                .unwrap_or(0),
            0
        );
    }

    #[test]
    fn preview_cache_path_hashes_voice_ids_with_sha256() {
        let root = Path::new("/tmp/yappy");
        assert_eq!(
            TtsService::preview_cache_path(root, "preset:alba"),
            root.join("previews")
                .join("32affe3ae9d70bb0d2bd227ad47bd4a7dcc6c8630e371a1f692fa678d0e062d3.wav")
        );
        assert_eq!(
            TtsService::preview_cache_path(root, "voice-1"),
            root.join("previews")
                .join("7666a5f9e42427033ffd9f9f2fb1d64d4fa71c281aaaebbbbddcb0110a5c462f.wav")
        );
    }

    #[test]
    fn add_voice_copies_source_exports_tensor_and_persists_record() {
        let data = tempfile::tempdir().expect("data dir");
        let (_source_dir, source) = make_source("clip.wav", b"reference-audio");
        let (runner, calls) = working_runner();
        let service = TtsService::with_runner(
            data.path().to_path_buf(),
            PathBuf::from("/test/pocket-tts"),
            runner,
            Duration::from_secs(5),
        );

        let voice = service
            .add_voice("  My reference voice  ", &source)
            .expect("add voice");

        assert_eq!(voice.name, "My reference voice");
        assert!(voice.created_at > 0);
        let connection = db::open(data.path()).expect("open db");
        let record = db::find_voice(&connection, &voice.id)
            .expect("find voice")
            .expect("voice record");
        assert_eq!(record.name, "My reference voice");
        assert_eq!(
            PathBuf::from(&record.source_path),
            paths::voices_dir(data.path())
                .join(&voice.id)
                .join("source.wav")
        );
        assert_eq!(
            PathBuf::from(&record.tensor_path),
            paths::voices_dir(data.path())
                .join(&voice.id)
                .join("voice.safetensors")
        );
        assert_eq!(
            fs::read(&record.source_path).expect("source copy"),
            b"reference-audio"
        );
        assert_eq!(
            fs::read(&record.tensor_path).expect("tensor"),
            b"safe-tensor"
        );
        assert_eq!(
            db::list_voices(&connection).expect("list voices"),
            vec![voice]
        );

        let recorded = calls.lock().expect("calls lock");
        assert_eq!(recorded.len(), 1);
        assert_eq!(recorded[0].executable, PathBuf::from("/test/pocket-tts"));
        assert_eq!(
            recorded[0].args,
            vec![
                "export-voice".to_string(),
                record.source_path.clone(),
                record.tensor_path.clone(),
                "--quiet".to_string()
            ]
        );
        let cache_env = recorded[0]
            .env
            .iter()
            .find(|(key, _)| key == "HF_HUB_CACHE")
            .map(|(_, value)| PathBuf::from(value));
        assert_eq!(cache_env, Some(paths::models_dir(data.path())));

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let source_mode = fs::metadata(&record.source_path)
                .expect("source metadata")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(source_mode, 0o600);
            let directory_mode = fs::metadata(
                PathBuf::from(&record.source_path)
                    .parent()
                    .expect("voice directory"),
            )
            .expect("directory metadata")
            .permissions()
            .mode()
                & 0o777;
            assert_eq!(directory_mode, 0o700);
        }
    }

    #[test]
    fn add_voice_rejects_bad_files_before_running_pocket_tts() {
        let (data, service, calls) = make_service();
        let (_source_dir, text_file) = make_source("notes.txt", b"not audio");
        let error = service
            .add_voice("Voice", &text_file)
            .expect_err("wrong type");
        assert_eq!(error.code, ErrorCode::InvalidInput);

        let (_source_dir, empty_file) = make_source("empty.wav", b"");
        let error = service.add_voice("Voice", &empty_file).expect_err("empty");
        assert_eq!(error.code, ErrorCode::InvalidInput);
        assert_eq!(error.message, "Choose a non-empty WAV or MP3 audio file.");

        let oversized_path = data.path().join("huge.wav");
        let file = fs::File::create(&oversized_path).expect("huge file");
        file.set_len(validation::MAX_UPLOAD_BYTES + 1)
            .expect("sparse length");
        let error = service
            .add_voice("Voice", &oversized_path)
            .expect_err("oversized");
        assert_eq!(error.code, ErrorCode::UploadTooLarge);
        assert_eq!(error.status, 413);

        assert!(calls.lock().expect("calls lock").is_empty());
        assert_eq!(
            fs::read_dir(paths::voices_dir(data.path()))
                .map(|entries| entries.count())
                .unwrap_or(0),
            0
        );
    }

    #[test]
    fn add_voice_cleans_up_files_and_record_when_export_fails() {
        let data = tempfile::tempdir().expect("data dir");
        let (_source_dir, source) = make_source("voice.wav", b"reference-audio");
        let (runner, _calls) = fake_runner(|args| {
            if args[0] == "export-voice" {
                fs::write(&args[2], b"partial tensor").expect("partial tensor");
            }
            Err(RunnerError::new(
                "The speech engine command failed.",
                "bad audio",
            ))
        });
        let service = TtsService::with_runner(
            data.path().to_path_buf(),
            PathBuf::from("/test/pocket-tts"),
            runner,
            Duration::from_secs(5),
        );

        let error = service
            .add_voice("Voice", &source)
            .expect_err("export fails");
        assert_eq!(error.code, ErrorCode::PocketTtsFailed);
        assert_eq!(error.status, 502);
        assert_eq!(
            error.message,
            "Yappy could not prepare this voice. Check that the audio file is readable."
        );
        let connection = db::open(data.path()).expect("open db");
        assert!(db::list_voices(&connection).expect("voices").is_empty());
        assert_eq!(
            fs::read_dir(paths::voices_dir(data.path()))
                .expect("voices dir")
                .count(),
            0
        );
    }

    #[test]
    fn add_voice_reports_a_readable_error_when_export_fails() {
        let data = tempfile::tempdir().expect("data dir");
        let (_source_dir, source) = make_source("voice.wav", b"reference-audio");
        let (runner, _calls) = fake_runner(|_| {
            Err(RunnerError::new(
                "The speech engine command failed.",
                "ERROR: We could not download the weights for the model with voice cloning, but you're trying to use voice cloning.",
            ))
        });
        let service = TtsService::with_runner(
            data.path().to_path_buf(),
            PathBuf::from("/test/pocket-tts"),
            runner,
            Duration::from_secs(5),
        );

        let error = service
            .add_voice("Voice", &source)
            .expect_err("export fails");
        assert_eq!(error.code, ErrorCode::PocketTtsFailed);
        assert_eq!(
            error.message,
            "Yappy could not prepare this voice. Check that the audio file is readable."
        );
    }

    #[test]
    fn preview_voice_generates_and_caches_by_voice_id_hash() {
        let (data, service, calls) = make_service();

        let first = service.preview_voice("preset:alba").expect("first preview");
        let expected_path = TtsService::preview_cache_path(data.path(), "preset:alba");
        assert_eq!(first.path, expected_path);
        assert!(!first.cached);
        assert_eq!(first.bytes, b"wave-audio".len() as u64);
        assert_eq!(fs::read(&first.path).expect("preview"), b"wave-audio");

        let second = service
            .preview_voice("preset:alba")
            .expect("cached preview");
        assert_eq!(second.path, expected_path);
        assert!(second.cached);
        assert_eq!(second.bytes, first.bytes);

        let recorded = calls.lock().expect("calls lock");
        assert_eq!(recorded.len(), 1);
        assert_eq!(recorded[0].args[0], "generate");
        assert_eq!(arg_after(&recorded[0].args, "--voice"), "alba");
        assert_eq!(
            arg_after(&recorded[0].args, "--text"),
            "Hi! I'm Alba. This is what I sound like."
        );
        assert_eq!(arg_after(&recorded[0].args, "--temperature"), "0.3");
        assert_eq!(arg_after(&recorded[0].args, "--noise-clamp"), "1");
        assert!(arg_after(&recorded[0].args, "--output-path").contains("pending-"));
        assert_eq!(
            fs::read_dir(paths::previews_dir(data.path()))
                .expect("previews dir")
                .count(),
            1
        );
    }

    #[test]
    fn preview_voice_reports_missing_export_and_runner_failures() {
        let (data, service, _calls) = make_service();
        let voice = add_upload(&service);
        let connection = db::open(data.path()).expect("open db");
        let record = db::find_voice(&connection, &voice.id)
            .expect("find")
            .expect("record");
        fs::remove_file(&record.tensor_path).expect("remove tensor");
        drop(connection);

        let error = service
            .preview_voice(&voice.id)
            .expect_err("missing tensor");
        assert_eq!(error.code, ErrorCode::PocketTtsFailed);
        assert_eq!(error.status, 500);
        assert_eq!(
            error.message,
            "This saved voice export is missing. Add the reference audio again to restore it."
        );

        let data = tempfile::tempdir().expect("data dir");
        let (runner, _calls) = fake_runner(|_| {
            Err(RunnerError::new(
                "The speech engine command failed.",
                "preview failed",
            ))
        });
        let service = TtsService::with_runner(
            data.path().to_path_buf(),
            PathBuf::from("/test/pocket-tts"),
            runner,
            Duration::from_secs(5),
        );
        let error = service
            .preview_voice("preset:alba")
            .expect_err("preview failure");
        assert_eq!(error.code, ErrorCode::PocketTtsFailed);
        assert_eq!(error.status, 502);
        assert_eq!(
            error.message,
            "Voice preview failed. Try again in a moment."
        );
        assert_eq!(
            fs::read_dir(paths::previews_dir(data.path()))
                .expect("previews dir")
                .count(),
            0
        );
    }

    #[test]
    fn generate_uses_requested_settings_and_persists_history() {
        let (data, service, calls) = make_service();
        let voice = add_upload(&service);
        calls.lock().expect("calls lock").clear();

        let generation = service
            .generate(GenerateInput {
                text: "  Custom settings.  ".to_string(),
                voice_id: voice.id.clone(),
                temperature: Some(0.7),
                noise_clamp: Some(0.5),
            })
            .expect("generate");

        assert_eq!(generation.text, "Custom settings.");
        assert_eq!(generation.voice_id, voice.id);
        assert_eq!(generation.voice_name, voice.name);
        assert!(generation.created_at > 0);
        assert_eq!(
            PathBuf::from(&generation.audio_path),
            paths::outputs_dir(data.path()).join(format!("{}.wav", generation.id))
        );
        assert_eq!(
            fs::read(&generation.audio_path).expect("audio"),
            b"wave-audio"
        );
        let connection = db::open(data.path()).expect("open db");
        assert_eq!(
            db::list_generations(&connection).expect("generations"),
            vec![generation.clone()]
        );

        let recorded = calls.lock().expect("calls lock");
        assert_eq!(recorded.len(), 1);
        assert_eq!(recorded[0].args[0], "generate");
        assert_eq!(arg_after(&recorded[0].args, "--text"), "Custom settings.");
        assert_eq!(
            arg_after(&recorded[0].args, "--voice"),
            PathBuf::from(
                &db::find_voice(&connection, &voice.id)
                    .expect("find")
                    .expect("record")
                    .tensor_path
            )
            .to_string_lossy()
        );
        assert_eq!(arg_after(&recorded[0].args, "--temperature"), "0.7");
        assert_eq!(arg_after(&recorded[0].args, "--noise-clamp"), "0.5");
        assert_eq!(
            arg_after(&recorded[0].args, "--output-path"),
            generation.audio_path
        );
    }

    #[test]
    fn generate_validates_before_running_and_requires_a_known_voice() {
        let (_data, service, calls) = make_service();
        let error = service
            .generate(GenerateInput {
                text: "  ".to_string(),
                voice_id: "preset:alba".to_string(),
                temperature: None,
                noise_clamp: None,
            })
            .expect_err("empty text");
        assert_eq!(error.status, 400);

        let error = service
            .generate(GenerateInput {
                text: "Hello".to_string(),
                voice_id: "missing".to_string(),
                temperature: None,
                noise_clamp: None,
            })
            .expect_err("missing voice");
        assert_eq!(error.code, ErrorCode::VoiceNotFound);
        assert_eq!(error.status, 404);
        assert_eq!(error.message, "That saved voice could not be found.");

        let error = service
            .generate(GenerateInput {
                text: "Hello".to_string(),
                voice_id: "preset:alba".to_string(),
                temperature: Some(2.5),
                noise_clamp: None,
            })
            .expect_err("bad temperature");
        assert_eq!(error.status, 400);
        assert!(calls.lock().expect("calls lock").is_empty());
    }

    #[test]
    fn generate_falls_back_to_source_audio_on_tensor_format_errors() {
        let data = tempfile::tempdir().expect("data dir");
        let calls: SharedCalls = Arc::new(Mutex::new(Vec::new()));
        let runner = Arc::new(FakeRunner {
            calls: calls.clone(),
            behavior: Box::new(|args| {
                if args[0] == "export-voice" {
                    fs::write(&args[2], b"safe-tensor").expect("tensor");
                    return Ok(());
                }
                let voice_path = arg_after(args, "--voice");
                if voice_path.ends_with(".safetensors") {
                    return Err(RunnerError::new(
                        "The speech engine command failed.",
                        "Unsupported safetensors voice format.",
                    ));
                }
                fs::write(arg_after(args, "--output-path"), b"wave-audio").expect("audio");
                Ok(())
            }),
        });
        let service = TtsService::with_runner(
            data.path().to_path_buf(),
            PathBuf::from("/test/pocket-tts"),
            runner,
            Duration::from_secs(5),
        );
        let (_source_dir, source) = make_source("voice.wav", b"reference-audio");
        let voice = service.add_voice("Voice", &source).expect("voice");
        let connection = db::open(data.path()).expect("open db");
        let record = db::find_voice(&connection, &voice.id)
            .expect("find")
            .expect("record");
        calls.lock().expect("calls lock").clear();

        let generation = service
            .generate(GenerateInput {
                text: "Hello".to_string(),
                voice_id: voice.id,
                temperature: None,
                noise_clamp: None,
            })
            .expect("fallback generation");

        assert!(Path::new(&generation.audio_path).is_file());
        let recorded = calls.lock().expect("calls lock");
        assert_eq!(recorded.len(), 2);
        assert_eq!(arg_after(&recorded[0].args, "--voice"), record.tensor_path);
        assert_eq!(arg_after(&recorded[1].args, "--voice"), record.source_path);
    }

    #[test]
    fn generate_does_not_fall_back_when_saved_tensor_is_missing() {
        let (data, service, calls) = make_service();
        let voice = add_upload(&service);
        let connection = db::open(data.path()).expect("open db");
        let record = db::find_voice(&connection, &voice.id)
            .expect("find")
            .expect("record");
        fs::remove_file(&record.tensor_path).expect("remove tensor");
        calls.lock().expect("calls lock").clear();

        let error = service
            .generate(GenerateInput {
                text: "Hello".to_string(),
                voice_id: voice.id,
                temperature: None,
                noise_clamp: None,
            })
            .expect_err("missing tensor");
        assert_eq!(error.code, ErrorCode::PocketTtsFailed);
        assert_eq!(error.status, 500);
        assert!(calls.lock().expect("calls lock").is_empty());
    }

    #[test]
    fn generate_cleans_up_failed_or_empty_outputs() {
        let data = tempfile::tempdir().expect("data dir");
        let (_source_dir, source) = make_source("voice.wav", b"reference-audio");
        let (runner, _calls) = fake_runner(|args| {
            if args[0] == "export-voice" {
                fs::write(&args[2], b"safe-tensor").expect("tensor");
                return Ok(());
            }
            fs::write(arg_after(args, "--output-path"), b"partial wav").expect("partial");
            Err(RunnerError::new(
                "The speech engine command failed.",
                "boom",
            ))
        });
        let service = TtsService::with_runner(
            data.path().to_path_buf(),
            PathBuf::from("/test/pocket-tts"),
            runner,
            Duration::from_secs(5),
        );
        let voice = service.add_voice("Voice", &source).expect("voice");
        let error = service
            .generate(GenerateInput {
                text: "Hello".to_string(),
                voice_id: voice.id.clone(),
                temperature: None,
                noise_clamp: None,
            })
            .expect_err("failed generation");
        assert_eq!(error.code, ErrorCode::PocketTtsFailed);
        assert_eq!(error.status, 502);
        assert_eq!(
            error.message,
            "Speech generation failed. Check the text and try again."
        );
        let connection = db::open(data.path()).expect("open db");
        assert!(db::list_generations(&connection).expect("gens").is_empty());
        assert_eq!(
            fs::read_dir(paths::outputs_dir(data.path()))
                .expect("outputs dir")
                .count(),
            0
        );

        let data = tempfile::tempdir().expect("data dir");
        let (runner, _calls) = fake_runner(|args| {
            if args[0] == "export-voice" {
                fs::write(&args[2], b"safe-tensor").expect("tensor");
                return Ok(());
            }
            Ok(())
        });
        let service = TtsService::with_runner(
            data.path().to_path_buf(),
            PathBuf::from("/test/pocket-tts"),
            runner,
            Duration::from_secs(5),
        );
        let (_source_dir, source) = make_source("voice.wav", b"reference-audio");
        let voice = service.add_voice("Voice", &source).expect("voice");
        let error = service
            .generate(GenerateInput {
                text: "Hello".to_string(),
                voice_id: voice.id,
                temperature: None,
                noise_clamp: None,
            })
            .expect_err("missing output");
        assert_eq!(error.code, ErrorCode::PocketTtsFailed);
        assert!(
            db::list_generations(&db::open(data.path()).expect("db"))
                .expect("gens")
                .is_empty()
        );
    }

    #[test]
    fn deletes_generations_and_voices_with_their_files_and_preview_cache() {
        let (data, service, _calls) = make_service();
        let voice = add_upload(&service);
        let preview = service.preview_voice(&voice.id).expect("preview");
        let generation = service
            .generate(GenerateInput {
                text: "Delete me.".to_string(),
                voice_id: voice.id.clone(),
                temperature: None,
                noise_clamp: None,
            })
            .expect("generate");

        service
            .delete_generation(&generation.id)
            .expect("delete generation");
        assert!(!Path::new(&generation.audio_path).exists());
        assert!(
            db::list_generations(&db::open(data.path()).expect("db"))
                .expect("gens")
                .is_empty()
        );
        let error = service
            .delete_generation("missing")
            .expect_err("missing generation");
        assert_eq!(error.code, ErrorCode::GenerationNotFound);
        assert_eq!(error.message, "That recent render could not be found.");

        let connection = db::open(data.path()).expect("db");
        let record = db::find_voice(&connection, &voice.id)
            .expect("find")
            .expect("record");
        let voice_dir = PathBuf::from(&record.source_path)
            .parent()
            .expect("voice dir")
            .to_path_buf();
        service.delete_voice(&voice.id).expect("delete voice");
        assert!(!voice_dir.exists());
        assert!(!preview.path.exists());
        assert!(
            db::list_voices(&db::open(data.path()).expect("db"))
                .expect("voices")
                .is_empty()
        );

        let error = service.delete_voice("missing").expect_err("missing voice");
        assert_eq!(error.code, ErrorCode::VoiceNotFound);
        let error = service.delete_voice("preset:alba").expect_err("preset");
        assert_eq!(error.code, ErrorCode::InvalidInput);
        assert_eq!(error.message, "Preset voices cannot be deleted.");
    }

    #[test]
    fn saves_generation_audio_to_the_chosen_destination() {
        let (_data, service, _calls) = make_service();
        let voice = add_upload(&service);
        let generation = service
            .generate(GenerateInput {
                text: "Save me.".to_string(),
                voice_id: voice.id,
                temperature: None,
                noise_clamp: None,
            })
            .expect("generate");
        let destination_dir = tempfile::tempdir().expect("destination");
        let destination = destination_dir.path().join("yappy-saved.wav");

        service
            .save_generation(&generation.id, &destination)
            .expect("save generation");
        assert_eq!(
            fs::read(&destination).expect("saved audio"),
            fs::read(&generation.audio_path).expect("source audio")
        );
        assert!(Path::new(&generation.audio_path).is_file());

        let error = service
            .save_generation("missing", &destination)
            .expect_err("missing generation");
        assert_eq!(error.code, ErrorCode::GenerationNotFound);

        let error = service
            .save_generation(&generation.id, destination_dir.path())
            .expect_err("directory destination");
        assert_eq!(error.code, ErrorCode::InvalidInput);
    }

    #[test]
    fn saving_never_copies_files_outside_outputs() {
        let (data, service, _calls) = make_service();
        let outside_file = data.path().join("outside.wav");
        fs::write(&outside_file, b"private").expect("outside file");
        let connection = db::open(data.path()).expect("db");
        let generation = db::GenerationRecord {
            id: "gen-save-traversal".to_string(),
            text: "Hello".to_string(),
            voice_id: "preset:alba".to_string(),
            voice_name: "Alba".to_string(),
            output_path: paths::outputs_dir(data.path())
                .join("../outside.wav")
                .to_string_lossy()
                .into_owned(),
            created_at: 1,
        };
        db::insert_generation(&connection, &generation).expect("insert generation");
        let destination_dir = tempfile::tempdir().expect("destination");
        let destination = destination_dir.path().join("saved.wav");
        let error = service
            .save_generation(&generation.id, &destination)
            .expect_err("traversal");
        assert_eq!(error.code, ErrorCode::GenerationNotFound);
        assert!(!destination.exists());
    }

    #[test]
    fn deletion_never_touches_paths_outside_storage_roots() {
        let (data, service, _calls) = make_service();
        let outside_file = data.path().join("outside.wav");
        fs::write(&outside_file, b"private").expect("outside file");
        let connection = db::open(data.path()).expect("db");
        let generation = db::GenerationRecord {
            id: "gen-traversal".to_string(),
            text: "Hello".to_string(),
            voice_id: "preset:alba".to_string(),
            voice_name: "Alba".to_string(),
            output_path: paths::outputs_dir(data.path())
                .join("../outside.wav")
                .to_string_lossy()
                .into_owned(),
            created_at: 1,
        };
        db::insert_generation(&connection, &generation).expect("insert generation");

        service
            .delete_generation("gen-traversal")
            .expect("delete generation");
        assert!(outside_file.exists());

        let outside_voice = data
            .path()
            .parent()
            .expect("parent")
            .join("outside-voice-yappy-test");
        let _ = fs::remove_dir_all(&outside_voice);
        fs::create_dir_all(&outside_voice).expect("outside voice");
        fs::write(outside_voice.join("keep.txt"), b"keep").expect("keep");
        let voice = db::VoiceRecord {
            id: "../../outside-voice-yappy-test".to_string(),
            name: "Traversal".to_string(),
            source_path: outside_voice
                .join("source.wav")
                .to_string_lossy()
                .into_owned(),
            tensor_path: outside_voice
                .join("voice.safetensors")
                .to_string_lossy()
                .into_owned(),
            created_at: 2,
        };
        db::insert_voice(&connection, &voice).expect("insert voice");

        service
            .delete_voice(&voice.id)
            .expect("delete traversal voice");
        assert!(outside_voice.join("keep.txt").exists());
        fs::remove_dir_all(&outside_voice).expect("cleanup outside voice");
    }

    #[cfg(unix)]
    #[test]
    fn deletion_removes_symlinks_without_touching_their_targets() {
        let (data, service, _calls) = make_service();
        let outside = tempfile::tempdir().expect("outside");
        let outside_file = outside.path().join("keep.wav");
        fs::write(&outside_file, b"private").expect("outside file");

        let outputs_root = paths::outputs_dir(data.path());
        paths::ensure_storage_dir(data.path(), &outputs_root).expect("outputs");
        let linked_output = outputs_root.join("linked.wav");
        std::os::unix::fs::symlink(&outside_file, &linked_output).expect("output symlink");
        let connection = db::open(data.path()).expect("db");
        let generation = db::GenerationRecord {
            id: "gen-symlink".to_string(),
            text: "Hello".to_string(),
            voice_id: "preset:alba".to_string(),
            voice_name: "Alba".to_string(),
            output_path: linked_output.to_string_lossy().into_owned(),
            created_at: 1,
        };
        db::insert_generation(&connection, &generation).expect("insert generation");
        service
            .delete_generation(&generation.id)
            .expect("delete symlink generation");
        assert!(!linked_output.exists());
        assert!(outside_file.exists());

        let voices_root = paths::voices_dir(data.path());
        paths::ensure_storage_dir(data.path(), &voices_root).expect("voices");
        let linked_voice = voices_root.join("voice-symlink");
        std::os::unix::fs::symlink(outside.path(), &linked_voice).expect("voice symlink");
        let voice = db::VoiceRecord {
            id: "voice-symlink".to_string(),
            name: "Linked".to_string(),
            source_path: linked_voice
                .join("source.wav")
                .to_string_lossy()
                .into_owned(),
            tensor_path: linked_voice
                .join("voice.safetensors")
                .to_string_lossy()
                .into_owned(),
            created_at: 2,
        };
        db::insert_voice(&connection, &voice).expect("insert voice");
        service
            .delete_voice(&voice.id)
            .expect("delete symlink voice");
        assert!(!linked_voice.exists());
        assert!(outside_file.exists());
    }
}
