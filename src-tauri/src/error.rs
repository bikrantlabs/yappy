use std::fmt;

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
#[allow(dead_code)] // Phase 2 commands construct the remaining codes.
pub enum ErrorCode {
    InvalidInput,
    UploadTooLarge,
    VoiceNotFound,
    GenerationNotFound,
    PocketTtsFailed,
    ModelNotReady,
    Internal,
}

#[derive(Debug, Clone, Serialize)]
pub struct AppError {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip)]
    #[allow(dead_code)] // Phase 2/3 use the status for HTTP-equivalent mapping.
    pub status: u16,
    #[serde(skip)]
    pub detail: Option<String>,
}

impl AppError {
    fn new(code: ErrorCode, message: impl Into<String>, status: u16) -> Self {
        Self {
            code,
            message: message.into(),
            status,
            detail: None,
        }
    }

    pub fn invalid_input(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::InvalidInput, message, 400)
    }

    pub fn invalid_input_with_status(message: impl Into<String>, status: u16) -> Self {
        Self::new(ErrorCode::InvalidInput, message, status)
    }

    pub fn upload_too_large() -> Self {
        Self::new(
            ErrorCode::UploadTooLarge,
            "Audio files must be 25 MB or smaller.",
            413,
        )
    }

    #[allow(dead_code)] // Phase 2 commands use the remaining constructors.
    pub fn voice_not_found() -> Self {
        Self::new(
            ErrorCode::VoiceNotFound,
            "That saved voice could not be found.",
            404,
        )
    }

    #[allow(dead_code)]
    pub fn generation_not_found() -> Self {
        Self::new(
            ErrorCode::GenerationNotFound,
            "That recent render could not be found.",
            404,
        )
    }

    #[allow(dead_code)]
    pub fn pocket_tts_failed(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::PocketTtsFailed, message, 502)
    }

    pub fn model_not_ready() -> Self {
        Self::new(
            ErrorCode::ModelNotReady,
            "Yappy is still getting its voice model ready. Try again once setup finishes.",
            503,
        )
    }

    pub fn voice_export_missing() -> Self {
        Self::new(
            ErrorCode::PocketTtsFailed,
            "This saved voice export is missing. Add the reference audio again to restore it.",
            500,
        )
    }

    pub fn internal(detail: impl Into<String>) -> Self {
        Self {
            code: ErrorCode::Internal,
            message: "The request could not be completed.".into(),
            status: 500,
            detail: Some(detail.into()),
        }
    }

    pub fn code_str(&self) -> &'static str {
        match self.code {
            ErrorCode::InvalidInput => "invalid_input",
            ErrorCode::UploadTooLarge => "upload_too_large",
            ErrorCode::VoiceNotFound => "voice_not_found",
            ErrorCode::GenerationNotFound => "generation_not_found",
            ErrorCode::PocketTtsFailed => "pocket_tts_failed",
            ErrorCode::ModelNotReady => "model_not_ready",
            ErrorCode::Internal => "internal",
        }
    }

    pub fn detail_message(&self) -> &str {
        self.detail.as_deref().unwrap_or(&self.message)
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl std::error::Error for AppError {}

impl From<rusqlite::Error> for AppError {
    fn from(error: rusqlite::Error) -> Self {
        Self::internal(error.to_string())
    }
}

impl From<std::io::Error> for AppError {
    fn from(error: std::io::Error) -> Self {
        Self::internal(error.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_code_and_message_for_the_bridge() {
        let value = serde_json::to_value(AppError::upload_too_large()).expect("json");
        assert_eq!(
            value,
            serde_json::json!({
                "code": "upload_too_large",
                "message": "Audio files must be 25 MB or smaller."
            })
        );
    }

    #[test]
    fn maps_missing_records_to_existing_toast_copy() {
        let voice = AppError::voice_not_found();
        assert_eq!(voice.code, ErrorCode::VoiceNotFound);
        assert_eq!(voice.code_str(), "voice_not_found");
        assert_eq!(voice.status, 404);
        assert_eq!(voice.message, "That saved voice could not be found.");

        let generation = AppError::generation_not_found();
        assert_eq!(generation.code, ErrorCode::GenerationNotFound);
        assert_eq!(generation.status, 404);
        assert_eq!(generation.message, "That recent render could not be found.");
    }

    #[test]
    fn maps_validation_and_tts_errors() {
        let invalid = AppError::invalid_input("Enter text and choose a saved voice.");
        assert_eq!(invalid.code, ErrorCode::InvalidInput);
        assert_eq!(invalid.status, 400);
        assert_eq!(invalid.message, "Enter text and choose a saved voice.");

        let upload = AppError::upload_too_large();
        assert_eq!(upload.code, ErrorCode::UploadTooLarge);
        assert_eq!(upload.status, 413);

        let tts = AppError::pocket_tts_failed("Voice preview failed. Try again in a moment.");
        assert_eq!(tts.code, ErrorCode::PocketTtsFailed);
        assert_eq!(tts.status, 502);
        assert_eq!(tts.message, "Voice preview failed. Try again in a moment.");

        let model = AppError::model_not_ready();
        assert_eq!(model.code, ErrorCode::ModelNotReady);
        assert_eq!(model.code_str(), "model_not_ready");
        assert_eq!(model.status, 503);
        assert!(model.message.contains("voice model ready"));
    }

    #[test]
    fn hides_unexpected_internal_details_behind_generic_message() {
        let error = AppError::from(rusqlite::Error::QueryReturnedNoRows);
        assert_eq!(error.code, ErrorCode::Internal);
        assert_eq!(error.status, 500);
        assert_eq!(error.message, "The request could not be completed.");
        assert_eq!(error.detail_message(), "Query returned no rows");
    }
}
