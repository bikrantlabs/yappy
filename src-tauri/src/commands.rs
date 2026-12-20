use std::path::{Path, PathBuf};
use std::time::Instant;

use serde::Serialize;
use serde_json::{Value, json};

use crate::error::AppError;
use crate::service::{GenerateInput, TtsService};
use crate::{db, logger, paths, presets};

const MAX_VOICE_BYTES: u64 = 25 * 1024 * 1024;

pub struct TtsRuntime {
    data_dir: PathBuf,
    cli_path: PathBuf,
}

impl TtsRuntime {
    pub fn new(data_dir: PathBuf, cli_path: PathBuf) -> Self {
        Self { data_dir, cli_path }
    }

    fn service(&self) -> TtsService {
        TtsService::new(self.data_dir.clone(), self.cli_path.clone())
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewDto {
    pub path: String,
    pub cached: bool,
    pub bytes: u64,
}

#[derive(Debug, Serialize)]
pub struct VoiceListDto {
    pub voices: Vec<db::VoiceDto>,
    pub presets: Vec<presets::PresetDto>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceFileDto {
    pub name: String,
    pub size: u64,
    pub mime: String,
}

fn report_failure(event: &str, error: AppError) -> AppError {
    logger::error(
        event,
        Some(error.detail_message()),
        &[("errorCode", Value::String(error.code_str().into()))],
    );
    error
}

#[tauri::command]
pub fn list_voices() -> Result<VoiceListDto, AppError> {
    let connection = db::open(&paths::data_dir())
        .map_err(|error| report_failure("voices_list_failed", error))?;
    let voices = db::list_voices(&connection)
        .map_err(|error| report_failure("voices_list_failed", error))?;
    Ok(VoiceListDto {
        voices,
        presets: presets::presets(),
    })
}

#[tauri::command]
pub fn list_generations() -> Result<Vec<db::GenerationDto>, AppError> {
    let connection = db::open(&paths::data_dir())
        .map_err(|error| report_failure("generations_list_failed", error))?;
    db::list_generations(&connection)
        .map_err(|error| report_failure("generations_list_failed", error))
}

#[tauri::command(async)]
pub fn add_voice(
    state: tauri::State<'_, TtsRuntime>,
    name: String,
    source_path: String,
) -> Result<db::VoiceDto, AppError> {
    let voice = state
        .service()
        .add_voice(&name, Path::new(&source_path))
        .map_err(|error| report_failure("api_request_failed", error))?;
    logger::info("voice_saved", None, &[("voiceId", json!(voice.id))]);
    Ok(voice)
}

#[tauri::command(async)]
pub fn delete_voice(state: tauri::State<'_, TtsRuntime>, id: String) -> Result<(), AppError> {
    state
        .service()
        .delete_voice(&id)
        .map_err(|error| report_failure("api_request_failed", error))?;
    logger::info("voice_deleted", None, &[("voiceId", json!(id))]);
    Ok(())
}

#[tauri::command(async)]
pub fn preview_voice(
    state: tauri::State<'_, TtsRuntime>,
    voice_id: String,
) -> Result<PreviewDto, AppError> {
    let started_at = Instant::now();
    logger::info(
        "voice_preview_requested",
        None,
        &[("voiceId", json!(voice_id))],
    );
    match state.service().preview_voice(&voice_id) {
        Ok(preview) => {
            logger::info(
                "voice_preview_served",
                None,
                &[
                    ("voiceId", json!(voice_id)),
                    ("cached", json!(preview.cached)),
                    ("bytes", json!(preview.bytes)),
                    ("durationMs", json!(started_at.elapsed().as_millis() as u64)),
                ],
            );
            Ok(PreviewDto {
                path: preview.path.to_string_lossy().into_owned(),
                cached: preview.cached,
                bytes: preview.bytes,
            })
        }
        Err(error) => {
            logger::error(
                "voice_preview_failed",
                Some(error.detail_message()),
                &[
                    ("voiceId", json!(voice_id)),
                    ("durationMs", json!(started_at.elapsed().as_millis() as u64)),
                    ("errorMessage", json!(error.detail_message())),
                ],
            );
            Err(error)
        }
    }
}

#[tauri::command(async)]
pub fn generate(
    state: tauri::State<'_, TtsRuntime>,
    text: String,
    voice_id: String,
    temperature: Option<f64>,
    noise_clamp: Option<f64>,
) -> Result<db::GenerationDto, AppError> {
    let generation = state
        .service()
        .generate(GenerateInput {
            text,
            voice_id,
            temperature,
            noise_clamp,
        })
        .map_err(|error| report_failure("api_request_failed", error))?;
    logger::info(
        "audio_generated",
        None,
        &[
            ("generationId", json!(generation.id)),
            ("voiceId", json!(generation.voice_id)),
        ],
    );
    Ok(generation)
}

#[tauri::command(async)]
pub fn delete_generation(state: tauri::State<'_, TtsRuntime>, id: String) -> Result<(), AppError> {
    state
        .service()
        .delete_generation(&id)
        .map_err(|error| report_failure("api_request_failed", error))?;
    logger::info("generation_deleted", None, &[("generationId", json!(id))]);
    Ok(())
}

#[tauri::command]
pub fn probe_voice_file(path: String) -> Result<VoiceFileDto, AppError> {
    let path = PathBuf::from(path);
    let metadata = std::fs::metadata(&path)
        .map_err(|error| AppError::invalid_input(format!("Could not read that file: {error}")))?;
    if !metadata.is_file() {
        return Err(AppError::invalid_input("Choose an audio file."));
    }
    if metadata.len() > MAX_VOICE_BYTES {
        return Err(AppError::upload_too_large());
    }

    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let mime = match extension.as_str() {
        "wav" => "audio/wav",
        "mp3" => "audio/mpeg",
        _ => return Err(AppError::invalid_input("WAV or MP3 only.")),
    };

    let name = path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("voice")
        .to_string();

    Ok(VoiceFileDto {
        name,
        size: metadata.len(),
        mime: mime.to_string(),
    })
}

#[tauri::command]
pub async fn pick_voice_file() -> Result<Option<String>, AppError> {
    println!("[spike] rust pick_voice_file opening");
    let file = rfd::AsyncFileDialog::new()
        .set_title("Choose a voice sample")
        .add_filter("Audio", &["wav", "mp3"])
        .pick_file()
        .await;
    let path = file.map(|handle| handle.path().to_string_lossy().into_owned());
    println!("[spike] rust pick_voice_file result {path:?}");
    Ok(path)
}

#[tauri::command]
pub fn spike_log(message: String) {
    println!("[spike] {message}");
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn probes_mp3_voice_file() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("sample.mp3");
        std::fs::write(&path, b"ID3").expect("write mp3");
        let info = probe_voice_file(path.to_string_lossy().into_owned()).expect("probe");
        assert_eq!(info.name, "sample.mp3");
        assert_eq!(info.size, 3);
        assert_eq!(info.mime, "audio/mpeg");
    }

    #[test]
    fn probe_rejects_missing_and_unsupported_files_with_app_codes() {
        let dir = tempfile::tempdir().expect("tempdir");
        let missing = probe_voice_file(
            dir.path()
                .join("missing.wav")
                .to_string_lossy()
                .into_owned(),
        )
        .expect_err("missing file");
        assert_eq!(missing.code_str(), "invalid_input");

        let unsupported_path = dir.path().join("note.txt");
        std::fs::write(&unsupported_path, b"nope").expect("write text");
        let unsupported =
            probe_voice_file(unsupported_path.to_string_lossy().into_owned()).expect_err("txt");
        assert_eq!(unsupported.code_str(), "invalid_input");
        assert_eq!(unsupported.message, "WAV or MP3 only.");

        let serialized = serde_json::to_value(&missing).expect("json");
        assert_eq!(serialized["code"], json!("invalid_input"));
        assert!(serialized["message"].as_str().is_some());
        assert!(serialized.get("detail").is_none());
    }

    #[test]
    fn asset_protocol_scope_is_limited_to_outputs_and_previews() {
        let config: Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).expect("tauri config");
        let scope = config["app"]["security"]["assetProtocol"]["scope"]
            .as_array()
            .expect("asset scope array");
        let patterns: Vec<&str> = scope
            .iter()
            .map(|value| value.as_str().expect("scope pattern"))
            .collect();
        assert_eq!(
            patterns,
            vec!["$HOME/.yappy/outputs/**", "$HOME/.yappy/previews/**"]
        );
    }
}
