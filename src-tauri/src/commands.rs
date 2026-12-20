use std::path::PathBuf;

use serde::Serialize;
use serde_json::Value;

use crate::error::AppError;
use crate::{db, logger, paths, presets};

const MAX_VOICE_BYTES: u64 = 25 * 1024 * 1024;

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
}
