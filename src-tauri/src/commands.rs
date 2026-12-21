use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Instant;

use serde::Serialize;
use serde_json::{Value, json};

use crate::error::AppError;
use crate::models::{ModelManager, ModelStatus};
use crate::service::{GenerateInput, TtsService};
use crate::{audio, db, logger, paths, presets};

pub struct TtsRuntime {
    data_dir: PathBuf,
    cli_path: PathBuf,
    models: ModelManager,
}

impl TtsRuntime {
    pub fn new(data_dir: PathBuf, cli_path: PathBuf, models: ModelManager) -> Self {
        Self {
            data_dir,
            cli_path,
            models,
        }
    }

    fn service(&self) -> TtsService {
        TtsService::new(self.data_dir.clone(), self.cli_path.clone())
    }

    fn ensure_model_ready(&self) -> Result<(), AppError> {
        self.models.ensure_ready()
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

fn report_failure(event: &str, error: AppError) -> AppError {
    logger::error(
        event,
        Some(error.detail_message()),
        &[("errorCode", Value::String(error.code_str().into()))],
    );
    error
}

fn truncate_log_text(value: &str, max_chars: usize) -> String {
    if value.chars().count() <= max_chars {
        return value.to_string();
    }
    let mut truncated: String = value.chars().take(max_chars).collect();
    truncated.push('…');
    truncated
}

#[tauri::command]
pub fn log_frontend(
    level: String,
    event: String,
    message: Option<String>,
    fields: Option<Value>,
) -> Result<(), AppError> {
    let parsed_level = logger::LogLevel::parse(&level)
        .ok_or_else(|| AppError::invalid_input("Unknown log level."))?;
    let event = event.trim();
    if event.is_empty() || event.chars().count() > 120 {
        return Err(AppError::invalid_input(
            "Log events must be between 1 and 120 characters.",
        ));
    }
    let message = message.map(|value| truncate_log_text(&value, 2000));
    let mut entries: Vec<(String, Value)> = Vec::new();
    if let Some(Value::Object(map)) = fields {
        for (key, value) in map.into_iter().take(32) {
            if key.is_empty()
                || key.chars().count() > 80
                || matches!(
                    key.as_str(),
                    "level" | "time" | "timestamp" | "event" | "msg"
                )
            {
                continue;
            }
            entries.push((key, value));
        }
    }
    let borrowed: Vec<(&str, Value)> = entries
        .iter()
        .map(|(key, value)| (key.as_str(), value.clone()))
        .collect();
    if let Some(logger) = logger::global() {
        logger.log(parsed_level, event, message.as_deref(), &borrowed);
    }
    Ok(())
}

#[tauri::command]
pub fn list_voices() -> Result<VoiceListDto, AppError> {
    let connection = db::open(&paths::data_dir())
        .map_err(|error| report_failure("voices_list_failed", error))?;
    let voices = db::list_voices(&connection)
        .map_err(|error| report_failure("voices_list_failed", error))?;
    let presets = presets::presets();
    logger::info(
        "voices_listed",
        None,
        &[
            ("voices", json!(voices.len())),
            ("presets", json!(presets.len())),
        ],
    );
    Ok(VoiceListDto { voices, presets })
}

#[tauri::command]
pub fn list_generations() -> Result<Vec<db::GenerationDto>, AppError> {
    let connection = db::open(&paths::data_dir())
        .map_err(|error| report_failure("generations_list_failed", error))?;
    let generations = db::list_generations(&connection)
        .map_err(|error| report_failure("generations_list_failed", error))?;
    logger::info(
        "generations_listed",
        None,
        &[("count", json!(generations.len()))],
    );
    Ok(generations)
}

#[tauri::command]
pub fn get_model_status(state: tauri::State<'_, TtsRuntime>) -> ModelStatus {
    let status = state.models.refresh_status();
    logger::info(
        "model_status_checked",
        None,
        &[("state", json!(status.state))],
    );
    status
}

#[tauri::command]
pub fn prepare_model(state: tauri::State<'_, TtsRuntime>) -> ModelStatus {
    logger::info("model_prepare_requested", None, &[]);
    state.models.prepare()
}

#[tauri::command(async)]
pub fn add_voice(
    state: tauri::State<'_, TtsRuntime>,
    name: String,
    source_path: String,
) -> Result<db::VoiceDto, AppError> {
    logger::info(
        "voice_upload_requested",
        None,
        &[
            ("voiceName", json!(name.trim())),
            (
                "fileName",
                json!(Path::new(&source_path)
                    .file_name()
                    .and_then(|value| value.to_str())
                    .unwrap_or_default()),
            ),
        ],
    );
    state
        .ensure_model_ready()
        .map_err(|error| report_failure("model_not_ready", error))?;
    let voice = state
        .service()
        .add_voice(&name, Path::new(&source_path))
        .map_err(|error| report_failure("api_request_failed", error))?;
    logger::info(
        "voice_saved",
        None,
        &[
            ("voiceId", json!(voice.id)),
            ("voiceName", json!(voice.name)),
            ("source", json!("upload")),
        ],
    );
    Ok(voice)
}

#[tauri::command(async)]
pub fn add_recorded_voice(
    state: tauri::State<'_, TtsRuntime>,
    request: tauri::ipc::Request<'_>,
) -> Result<db::VoiceDto, AppError> {
    state
        .ensure_model_ready()
        .map_err(|error| report_failure("model_not_ready", error))?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(report_failure(
            "api_request_failed",
            AppError::invalid_input("Could not read the recording."),
        ));
    };
    let (name, sample_rate) = parse_recording_headers(request.headers())
        .map_err(|error| report_failure("api_request_failed", error))?;
    logger::info(
        "voice_recording_requested",
        None,
        &[
            ("voiceName", json!(name.trim())),
            ("sampleRate", json!(sample_rate)),
            ("bytes", json!(bytes.len())),
        ],
    );
    let samples = audio::samples_from_le_bytes(bytes).map_err(|_| {
        report_failure(
            "api_request_failed",
            AppError::invalid_input("Could not read the recording."),
        )
    })?;
    logger::info(
        "voice_recording_decoded",
        None,
        &[
            ("sampleCount", json!(samples.len())),
            ("sampleRate", json!(sample_rate)),
        ],
    );
    let voice = state
        .service()
        .add_recorded_voice(&name, &samples, sample_rate)
        .map_err(|error| report_failure("api_request_failed", error))?;
    logger::info(
        "voice_saved",
        None,
        &[
            ("voiceId", json!(voice.id)),
            ("voiceName", json!(voice.name)),
            ("source", json!("recording")),
            ("sampleRate", json!(sample_rate)),
        ],
    );
    Ok(voice)
}

#[tauri::command(async)]
pub fn delete_voice(state: tauri::State<'_, TtsRuntime>, id: String) -> Result<(), AppError> {
    logger::info("voice_delete_requested", None, &[("voiceId", json!(id))]);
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
    state
        .ensure_model_ready()
        .map_err(|error| report_failure("model_not_ready", error))?;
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
    logger::info(
        "audio_generation_requested",
        None,
        &[
            ("voiceId", json!(voice_id)),
            ("textLength", json!(text.chars().count())),
            ("temperature", json!(temperature)),
            ("noiseClamp", json!(noise_clamp)),
        ],
    );
    state
        .ensure_model_ready()
        .map_err(|error| report_failure("model_not_ready", error))?;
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

#[tauri::command(async)]
pub async fn save_generation(
    state: tauri::State<'_, TtsRuntime>,
    id: String,
) -> Result<Option<String>, AppError> {
    let service = state.service();
    let safe_id: String = id
        .chars()
        .filter(|character| {
            character.is_ascii_alphanumeric() || *character == '-' || *character == '_'
        })
        .collect();
    let file_stem = if safe_id.is_empty() {
        "render"
    } else {
        safe_id.as_str()
    };
    let default_name = format!("yappy-{file_stem}.wav");
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_title("Save audio")
        .set_file_name(&default_name)
        .add_filter("WAV audio", &["wav"])
        .save_file()
        .await
    else {
        logger::info("audio_save_cancelled", None, &[("generationId", json!(id))]);
        return Ok(None);
    };
    let destination = file.path().to_path_buf();
    service
        .save_generation(&id, &destination)
        .map_err(|error| report_failure("generation_save_failed", error))?;
    logger::info("audio_saved", None, &[("generationId", json!(id))]);
    Ok(Some(destination.to_string_lossy().into_owned()))
}

#[tauri::command(async)]
pub fn copy_text(text: String) -> Result<(), AppError> {
    let char_count = text.chars().count();
    copy_to_clipboard(&text)
        .map_err(|error| report_failure("clipboard_copy_failed", AppError::internal(error)))?;
    logger::info("text_copied", None, &[("charCount", json!(char_count))]);
    Ok(())
}

#[tauri::command]
pub fn open_logs_folder() -> Result<(), AppError> {
    let logs = paths::logs_dir(&paths::data_dir());
    open_target(&logs.to_string_lossy())
        .map_err(|error| report_failure("logs_folder_open_failed", AppError::internal(error)))?;
    logger::info("logs_folder_opened", None, &[]);
    Ok(())
}

#[tauri::command]
pub async fn pick_voice_file() -> Result<Option<String>, AppError> {
    let file = rfd::AsyncFileDialog::new()
        .set_title("Choose a voice sample")
        .add_filter("Audio", &["wav", "mp3"])
        .pick_file()
        .await;
    let picked = file.is_some();
    logger::info("voice_file_picked", None, &[("picked", json!(picked))]);
    Ok(file.map(|handle| handle.path().to_string_lossy().into_owned()))
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

fn percent_decode_utf8(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            if index + 2 >= bytes.len() {
                return None;
            }
            let high = hex_value(bytes[index + 1])?;
            let low = hex_value(bytes[index + 2])?;
            decoded.push((high << 4) | low);
            index += 3;
        } else {
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(decoded).ok()
}

fn parse_recording_headers(headers: &tauri::http::HeaderMap) -> Result<(String, u32), AppError> {
    let name = headers
        .get("x-voice-name")
        .and_then(|value| value.to_str().ok())
        .and_then(percent_decode_utf8)
        .ok_or_else(|| AppError::invalid_input("Could not read the recording."))?;
    let sample_rate = headers
        .get("x-sample-rate")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.trim().parse::<u32>().ok())
        .ok_or_else(|| AppError::invalid_input("Could not read the recording."))?;
    Ok((name, sample_rate))
}

fn copy_to_clipboard(text: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let (program, args): (&str, &[&str]) = ("pbcopy", &[]);
    #[cfg(target_os = "windows")]
    let (program, args): (&str, &[&str]) = ("clip", &[]);
    #[cfg(all(unix, not(target_os = "macos")))]
    let (program, args): (&str, &[&str]) = ("wl-copy", &[]);

    let mut child = Command::new(program)
        .args(args)
        .stdin(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Could not start clipboard command: {error}"))?;
    let mut stdin = child
        .stdin
        .take()
        .ok_or_else(|| "Could not open clipboard input.".to_string())?;
    stdin
        .write_all(text.as_bytes())
        .map_err(|error| format!("Could not write to clipboard: {error}"))?;
    drop(stdin);
    let status = child
        .wait()
        .map_err(|error| format!("Could not finish clipboard copy: {error}"))?;
    if !status.success() {
        return Err(format!("Clipboard command exited with {status}."));
    }
    Ok(())
}

pub fn open_target(target: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = Command::new("open");
        command.arg(target);
        command
    };
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = Command::new("cmd");
        command.args(["/C", "start", "", target]);
        command
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = {
        let mut command = Command::new("xdg-open");
        command.arg(target);
        command
    };

    let status = command
        .status()
        .map_err(|error| format!("Could not open {target}: {error}"))?;
    if !status.success() {
        return Err(format!("Opening {target} exited with {status}."));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percent_decodes_recording_names() {
        assert_eq!(
            percent_decode_utf8("My%20voice").as_deref(),
            Some("My voice")
        );
        assert_eq!(percent_decode_utf8("Caf%C3%A9").as_deref(), Some("Café"));
        assert_eq!(
            percent_decode_utf8("Plain name").as_deref(),
            Some("Plain name")
        );
        assert_eq!(percent_decode_utf8("Bad%2"), None);
        assert_eq!(percent_decode_utf8("Bad%ZZ"), None);
        assert_eq!(percent_decode_utf8("%FF"), None);
    }

    #[test]
    fn parses_recording_headers() {
        let mut headers = tauri::http::HeaderMap::new();
        headers.insert(
            "x-voice-name",
            tauri::http::HeaderValue::from_static("Evening%20host"),
        );
        headers.insert(
            "x-sample-rate",
            tauri::http::HeaderValue::from_static("48000"),
        );
        let (name, rate) = parse_recording_headers(&headers).expect("headers");
        assert_eq!(name, "Evening host");
        assert_eq!(rate, 48_000);

        let empty = tauri::http::HeaderMap::new();
        let error = parse_recording_headers(&empty).expect_err("missing name");
        assert_eq!(error.message, "Could not read the recording.");

        let mut missing_rate = tauri::http::HeaderMap::new();
        missing_rate.insert(
            "x-voice-name",
            tauri::http::HeaderValue::from_static("Voice"),
        );
        let error = parse_recording_headers(&missing_rate).expect_err("missing rate");
        assert_eq!(error.message, "Could not read the recording.");

        let mut bad_rate = tauri::http::HeaderMap::new();
        bad_rate.insert(
            "x-voice-name",
            tauri::http::HeaderValue::from_static("Voice"),
        );
        bad_rate.insert(
            "x-sample-rate",
            tauri::http::HeaderValue::from_static("fast"),
        );
        let error = parse_recording_headers(&bad_rate).expect_err("bad rate");
        assert_eq!(error.message, "Could not read the recording.");
    }

    #[test]
    fn validates_frontend_log_requests() {
        let bad_level = log_frontend("verbose".into(), "event".into(), None, None)
            .expect_err("bad level");
        assert_eq!(bad_level.message, "Unknown log level.");

        let empty_event = log_frontend("info".into(), "   ".into(), None, None)
            .expect_err("empty event");
        assert_eq!(
            empty_event.message,
            "Log events must be between 1 and 120 characters."
        );

        let long_event = log_frontend("info".into(), "a".repeat(121), None, None)
            .expect_err("long event");
        assert_eq!(
            long_event.message,
            "Log events must be between 1 and 120 characters."
        );

        log_frontend(
            "warn".into(),
            "frontend_test".into(),
            Some("hello".into()),
            Some(json!({"command": "list_voices", "level": "error"})),
        )
        .expect("valid frontend log");
        assert_eq!(truncate_log_text("hello", 10), "hello");
        assert_eq!(truncate_log_text("hello world", 5), "hello…");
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
