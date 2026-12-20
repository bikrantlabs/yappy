use std::ffi::OsString;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use crate::paths;

pub const DEFAULT_TTS_TIMEOUT: Duration = Duration::from_secs(10 * 60);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RunnerError {
    pub message: String,
    pub stderr: String,
}

impl RunnerError {
    pub fn new(message: impl Into<String>, stderr: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            stderr: stderr.into(),
        }
    }
}

pub trait PocketTtsRunner: Send + Sync {
    fn run(
        &self,
        executable: &Path,
        args: &[String],
        env: &[(OsString, OsString)],
        timeout: Duration,
    ) -> Result<(), RunnerError>;
}

pub struct SystemRunner;

impl PocketTtsRunner for SystemRunner {
    fn run(
        &self,
        executable: &Path,
        args: &[String],
        env: &[(OsString, OsString)],
        timeout: Duration,
    ) -> Result<(), RunnerError> {
        let mut child = Command::new(executable)
            .args(args)
            .envs(
                env.iter()
                    .map(|(key, value)| (key.as_os_str(), value.as_os_str())),
            )
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|error| {
                RunnerError::new(format!("Could not start Pocket TTS: {error}"), "")
            })?;

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let stdout_reader = thread::spawn(move || {
            if let Some(pipe) = stdout {
                let mut buffer = Vec::new();
                let _ = pipe.take(8 * 1024 * 1024).read_to_end(&mut buffer);
            }
        });
        let stderr_reader = thread::spawn(move || {
            let mut buffer = Vec::new();
            if let Some(pipe) = stderr {
                let _ = pipe.take(8 * 1024 * 1024).read_to_end(&mut buffer);
            }
            String::from_utf8_lossy(&buffer).into_owned()
        });

        let deadline = Instant::now() + timeout;
        loop {
            match child.try_wait() {
                Ok(Some(status)) => {
                    let _ = stdout_reader.join();
                    let stderr = stderr_reader.join().unwrap_or_default();
                    if status.success() {
                        return Ok(());
                    }
                    return Err(RunnerError::new("Pocket TTS command failed.", stderr));
                }
                Ok(None) => {
                    if Instant::now() >= deadline {
                        let _ = child.kill();
                        let _ = child.wait();
                        let _ = stdout_reader.join();
                        let stderr = stderr_reader.join().unwrap_or_default();
                        return Err(RunnerError::new("Pocket TTS command timed out.", stderr));
                    }
                    thread::sleep(Duration::from_millis(10));
                }
                Err(error) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    let _ = stdout_reader.join();
                    let stderr = stderr_reader.join().unwrap_or_default();
                    return Err(RunnerError::new(
                        format!("Could not wait for Pocket TTS: {error}"),
                        stderr,
                    ));
                }
            }
        }
    }
}

pub fn binary_name() -> &'static str {
    if cfg!(windows) {
        "pocket-tts.exe"
    } else {
        "pocket-tts"
    }
}

pub fn dev_binary_candidates(exe_name: &str) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("bin").join(exe_name));
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("bin")
            .join(exe_name),
    );
    candidates
}

pub fn resolve_pocket_tts_bin(
    env_value: Option<OsString>,
    dev_candidates: &[PathBuf],
    resource_dir: Option<&Path>,
    exe_name: &str,
) -> PathBuf {
    if let Some(value) = env_value {
        let value = value.to_string_lossy();
        let trimmed = value.trim();
        if !trimmed.is_empty() {
            let path = PathBuf::from(trimmed);
            if path.is_absolute() {
                return path;
            }
            return std::env::current_dir()
                .map(|cwd| cwd.join(&path))
                .unwrap_or(path);
        }
    }

    for candidate in dev_candidates {
        if candidate.is_file() {
            return candidate.clone();
        }
    }

    if let Some(resource_dir) = resource_dir {
        return resource_dir.join("bin").join(exe_name);
    }

    dev_candidates
        .first()
        .cloned()
        .unwrap_or_else(|| PathBuf::from("bin").join(exe_name))
}

fn runtime_dev_candidates(exe_name: &str, debug_build: bool) -> Vec<PathBuf> {
    if debug_build {
        dev_binary_candidates(exe_name)
    } else {
        Vec::new()
    }
}

pub fn resolve_runtime_cli_path(resource_dir: Option<&Path>) -> PathBuf {
    let exe_name = binary_name();
    let dev_candidates = runtime_dev_candidates(exe_name, cfg!(debug_assertions));
    resolve_pocket_tts_bin(
        std::env::var_os("POCKET_TTS_BIN"),
        &dev_candidates,
        resource_dir,
        exe_name,
    )
}

pub fn model_cache_env(data_dir: &Path) -> Vec<(OsString, OsString)> {
    let models = paths::models_dir(data_dir);
    vec![
        (
            OsString::from("HF_HUB_CACHE"),
            models.as_os_str().to_os_string(),
        ),
        (
            OsString::from("HUGGINGFACE_HUB_CACHE"),
            models.as_os_str().to_os_string(),
        ),
        (
            OsString::from("HF_HUB_DISABLE_TELEMETRY"),
            OsString::from("1"),
        ),
    ]
}

pub fn warmup_generate_args(text: &str, voice: &str, output: &Path) -> Vec<String> {
    vec![
        "generate".to_string(),
        "--text".to_string(),
        text.to_string(),
        "--voice".to_string(),
        voice.to_string(),
        "--temperature".to_string(),
        "0.3".to_string(),
        "--noise-clamp".to_string(),
        "1".to_string(),
        "--output-path".to_string(),
        output.to_string_lossy().into_owned(),
    ]
}

pub fn warmup_export_args(source: &Path, tensor: &Path) -> Vec<String> {
    vec![
        "export-voice".to_string(),
        source.to_string_lossy().into_owned(),
        tensor.to_string_lossy().into_owned(),
    ]
}

pub fn export_voice_args(source: &Path, tensor: &Path) -> Vec<String> {
    vec![
        "export-voice".to_string(),
        source.to_string_lossy().into_owned(),
        tensor.to_string_lossy().into_owned(),
        "--quiet".to_string(),
    ]
}

pub fn generate_args(
    text: &str,
    voice: &str,
    output: &Path,
    temperature: f64,
    noise_clamp: f64,
) -> Vec<String> {
    vec![
        "generate".to_string(),
        "--text".to_string(),
        text.to_string(),
        "--voice".to_string(),
        voice.to_string(),
        "--temperature".to_string(),
        temperature.to_string(),
        "--noise-clamp".to_string(),
        noise_clamp.to_string(),
        "--output-path".to_string(),
        output.to_string_lossy().into_owned(),
        "--quiet".to_string(),
    ]
}

pub fn is_cloning_model_unavailable(error: &RunnerError) -> bool {
    let stderr = error.stderr.to_ascii_lowercase();
    stderr.contains("could not download the weights for the model with voice cloning")
        || stderr.contains("accept the terms")
        || (stderr.contains("kyutai/pocket-tts") && stderr.contains("auth login"))
}

pub fn is_tensor_format_error(error: &RunnerError) -> bool {
    let stderr = error.stderr.to_ascii_lowercase();
    if stderr.contains("not a safetensors file") {
        return true;
    }
    stderr
        .lines()
        .any(|line| line.contains("unsupported") && line.contains("safetensors"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::OsString;
    use std::fs;
    use std::time::Instant;

    #[test]
    fn resolves_binary_from_env_then_dev_then_resources() {
        let directory = tempfile::tempdir().expect("temp");
        let dev = directory.path().join("dev-bin");
        fs::create_dir_all(&dev).expect("dev dir");
        let dev_bin = dev.join("pocket-tts");
        fs::write(&dev_bin, b"dev").expect("dev bin");
        let resources = directory.path().join("Resources");
        fs::create_dir_all(resources.join("bin")).expect("resource dir");

        let from_env = resolve_pocket_tts_bin(
            Some(OsString::from("/custom/pocket-tts")),
            std::slice::from_ref(&dev_bin),
            Some(&resources),
            "pocket-tts",
        );
        assert_eq!(from_env, std::path::PathBuf::from("/custom/pocket-tts"));

        let from_dev = resolve_pocket_tts_bin(
            Some(OsString::from("   ")),
            std::slice::from_ref(&dev_bin),
            Some(&resources),
            "pocket-tts",
        );
        assert_eq!(from_dev, dev_bin);

        let missing_dev = directory.path().join("missing/pocket-tts");
        let from_resources = resolve_pocket_tts_bin(
            None,
            std::slice::from_ref(&missing_dev),
            Some(&resources),
            "pocket-tts.exe",
        );
        assert_eq!(from_resources, resources.join("bin/pocket-tts.exe"));
    }

    #[test]
    fn uses_platform_binary_name() {
        #[cfg(windows)]
        assert_eq!(binary_name(), "pocket-tts.exe");
        #[cfg(not(windows))]
        assert_eq!(binary_name(), "pocket-tts");
    }

    #[test]
    fn only_uses_dev_binaries_in_debug_builds() {
        assert!(runtime_dev_candidates("pocket-tts", false).is_empty());
        assert!(!runtime_dev_candidates("pocket-tts", true).is_empty());
    }

    #[test]
    fn builds_export_and_generate_commands_in_expected_order() {
        assert_eq!(
            export_voice_args(
                std::path::Path::new("/data/source.wav"),
                std::path::Path::new("/data/voice.safetensors")
            ),
            vec![
                "export-voice",
                "/data/source.wav",
                "/data/voice.safetensors",
                "--quiet"
            ]
        );

        assert_eq!(
            generate_args(
                "Hello there",
                "alba",
                std::path::Path::new("/out/render.wav"),
                0.3,
                1.0
            ),
            vec![
                "generate",
                "--text",
                "Hello there",
                "--voice",
                "alba",
                "--temperature",
                "0.3",
                "--noise-clamp",
                "1",
                "--output-path",
                "/out/render.wav",
                "--quiet"
            ]
        );
    }

    #[test]
    fn points_pocket_tts_at_the_yappy_model_cache() {
        let data_dir = std::path::Path::new("/Users/tester/.yappy");
        let env = model_cache_env(data_dir);
        let get = |key: &str| {
            env.iter()
                .find(|(name, _)| name == key)
                .map(|(_, value)| value.to_string_lossy().into_owned())
        };
        assert_eq!(
            get("HF_HUB_CACHE").as_deref(),
            Some("/Users/tester/.yappy/models")
        );
        assert_eq!(
            get("HUGGINGFACE_HUB_CACHE").as_deref(),
            Some("/Users/tester/.yappy/models")
        );
        assert_eq!(get("HF_HUB_DISABLE_TELEMETRY").as_deref(), Some("1"));
    }

    #[test]
    fn builds_unquiet_warmup_commands() {
        assert_eq!(
            warmup_generate_args(
                "Hello from Yappy.",
                "alba",
                std::path::Path::new("/tmp/warm.wav")
            ),
            vec![
                "generate",
                "--text",
                "Hello from Yappy.",
                "--voice",
                "alba",
                "--temperature",
                "0.3",
                "--noise-clamp",
                "1",
                "--output-path",
                "/tmp/warm.wav"
            ]
        );
        assert_eq!(
            warmup_export_args(
                std::path::Path::new("/tmp/warm.wav"),
                std::path::Path::new("/tmp/warm.safetensors")
            ),
            vec!["export-voice", "/tmp/warm.wav", "/tmp/warm.safetensors"]
        );
    }

    #[test]
    fn detects_tensor_format_errors_from_stderr() {
        let error = |stderr: &str| RunnerError::new("Pocket TTS command failed.", stderr);
        assert!(is_tensor_format_error(&error(
            "Not a safetensors file: bad header"
        )));
        assert!(is_tensor_format_error(&error(
            "Unsupported safetensors voice format."
        )));
        assert!(is_tensor_format_error(&error(
            "safetensors: unsupported dtype"
        )));
        assert!(!is_tensor_format_error(&error("some unrelated failure")));
    }

    #[test]
    fn detects_gated_voice_cloning_model_errors() {
        let error = |stderr: &str| RunnerError::new("Pocket TTS command failed.", stderr);
        assert!(is_cloning_model_unavailable(&error(
            "ERROR: We could not download the weights for the model with voice cloning, but you're trying to use voice cloning."
        )));
        assert!(is_cloning_model_unavailable(&error(
            "go to https://huggingface.co/kyutai/pocket-tts and accept the terms, then make sure you're logged in locally with `uvx hf auth login`."
        )));
        assert!(!is_cloning_model_unavailable(&error(
            "Not a safetensors file: bad header"
        )));
    }

    #[cfg(unix)]
    #[test]
    fn system_runner_returns_output_status_stderr_and_enforces_timeout() {
        let runner = SystemRunner;
        runner
            .run(
                std::path::Path::new("sh"),
                &["-c".to_string(), "exit 0".to_string()],
                &[],
                std::time::Duration::from_secs(2),
            )
            .expect("success");

        runner
            .run(
                std::path::Path::new("sh"),
                &[
                    "-c".to_string(),
                    "test \"$HF_HUB_CACHE\" = \"/tmp/yappy-models\"".to_string(),
                ],
                &[(
                    OsString::from("HF_HUB_CACHE"),
                    OsString::from("/tmp/yappy-models"),
                )],
                std::time::Duration::from_secs(2),
            )
            .expect("env passed through");

        let failure = runner
            .run(
                std::path::Path::new("sh"),
                &[
                    "-c".to_string(),
                    "echo 'Unsupported safetensors voice format.' >&2; exit 2".to_string(),
                ],
                &[],
                std::time::Duration::from_secs(2),
            )
            .expect_err("failure");
        assert_eq!(failure.message, "Pocket TTS command failed.");
        assert!(failure.stderr.contains("Unsupported safetensors"));
        assert!(is_tensor_format_error(&failure));

        let started = Instant::now();
        let timeout = runner
            .run(
                std::path::Path::new("sleep"),
                &["5".to_string()],
                &[],
                std::time::Duration::from_millis(50),
            )
            .expect_err("timeout");
        assert!(timeout.message.contains("timed out"));
        assert!(started.elapsed() < std::time::Duration::from_secs(2));
    }
}
