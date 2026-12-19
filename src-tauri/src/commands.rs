use std::path::PathBuf;

use serde::Serialize;

use crate::{db, paths, presets};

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

#[tauri::command]
pub fn list_voices() -> Result<VoiceListDto, String> {
    let connection =
        db::open(&paths::data_dir()).map_err(|error| format!("Could not open local history: {error}"))?;
    let voices =
        db::list_voices(&connection).map_err(|error| format!("Could not read voices: {error}"))?;
    Ok(VoiceListDto {
        voices,
        presets: presets::presets(),
    })
}

#[tauri::command]
pub fn list_generations() -> Result<Vec<db::GenerationDto>, String> {
    let connection =
        db::open(&paths::data_dir()).map_err(|error| format!("Could not open local history: {error}"))?;
    db::list_generations(&connection).map_err(|error| format!("Could not read renders: {error}"))
}

#[tauri::command]
pub fn probe_voice_file(path: String) -> Result<VoiceFileDto, String> {
    let path = PathBuf::from(path);
    let metadata =
        std::fs::metadata(&path).map_err(|error| format!("Could not read that file: {error}"))?;
    if !metadata.is_file() {
        return Err("Choose an audio file.".into());
    }
    if metadata.len() > MAX_VOICE_BYTES {
        return Err("Audio files must be 25 MB or smaller.".into());
    }

    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let mime = match extension.as_str() {
        "wav" => "audio/wav",
        "mp3" => "audio/mpeg",
        _ => return Err("WAV or MP3 only.".into()),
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
pub async fn pick_voice_file() -> Result<Option<String>, String> {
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
}
