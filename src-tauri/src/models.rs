use std::collections::VecDeque;
use std::ffi::OsString;
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::json;
use uuid::Uuid;

use crate::error::AppError;
use crate::runner::{self, PocketTtsRunner, SystemRunner};
use crate::{logger, paths};

pub const STATUS_EVENT: &str = "model-progress";
pub const MODEL_REPO_DIR: &str = "models--kyutai--pocket-tts";
pub const BASE_REPO_DIR: &str = "models--kyutai--pocket-tts-without-voice-cloning";
const WEIGHTS_FILE: &str = "languages/english/model.safetensors";
const TOKENIZER_FILE: &str = "languages/english/tokenizer.json";
const CACHE_POLL_INTERVAL: Duration = Duration::from_millis(400);
const WARMUP_TIMEOUT: Duration = Duration::from_secs(30 * 60);
const WARMUP_INACTIVITY_TIMEOUT: Duration = Duration::from_secs(8 * 60);
const TAIL_LINES: usize = 40;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ModelState {
    Missing,
    Preparing,
    Ready,
    Error,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ModelStage {
    Downloading,
    Loading,
    Preparing,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStatus {
    pub state: ModelState,
    pub stage: Option<ModelStage>,
    pub downloaded_bytes: u64,
    pub cloning_ready: bool,
    pub message: Option<String>,
}

impl ModelStatus {
    fn missing(downloaded_bytes: u64, cloning_ready: bool) -> Self {
        Self {
            state: ModelState::Missing,
            stage: None,
            downloaded_bytes,
            cloning_ready,
            message: None,
        }
    }

    fn preparing(stage: ModelStage, downloaded_bytes: u64, cloning_ready: bool) -> Self {
        Self {
            state: ModelState::Preparing,
            stage: Some(stage),
            downloaded_bytes,
            cloning_ready,
            message: None,
        }
    }

    fn ready(downloaded_bytes: u64, cloning_ready: bool) -> Self {
        Self {
            state: ModelState::Ready,
            stage: None,
            downloaded_bytes,
            cloning_ready,
            message: None,
        }
    }

    fn error(downloaded_bytes: u64, cloning_ready: bool, message: impl Into<String>) -> Self {
        Self {
            state: ModelState::Error,
            stage: None,
            downloaded_bytes,
            cloning_ready,
            message: Some(message.into()),
        }
    }
}

pub type StatusListener = Arc<dyn Fn(&ModelStatus) + Send + Sync>;

struct ManagerState {
    status: ModelStatus,
    running: bool,
}

#[derive(Clone)]
pub struct ModelManager {
    data_dir: PathBuf,
    cli_path: PathBuf,
    state: Arc<Mutex<ManagerState>>,
    listener: Option<StatusListener>,
    legacy_dir: Option<PathBuf>,
}

impl ModelManager {
    pub fn new(data_dir: PathBuf, cli_path: PathBuf, listener: Option<StatusListener>) -> Self {
        Self::with_legacy(data_dir, cli_path, listener, paths::legacy_hub_dir())
    }

    fn with_legacy(
        data_dir: PathBuf,
        cli_path: PathBuf,
        listener: Option<StatusListener>,
        legacy_dir: Option<PathBuf>,
    ) -> Self {
        let models = paths::models_dir(&data_dir);
        let downloaded_bytes = cache_size_bytes(&models);
        let cloning_ready = cloning_model_ready(&models);
        let status = if base_model_ready(&models) {
            ModelStatus::ready(downloaded_bytes, cloning_ready)
        } else {
            ModelStatus::missing(downloaded_bytes, cloning_ready)
        };
        Self {
            data_dir,
            cli_path,
            state: Arc::new(Mutex::new(ManagerState {
                status,
                running: false,
            })),
            listener,
            legacy_dir,
        }
    }

    pub fn status(&self) -> ModelStatus {
        self.state.lock().expect("model state lock").status.clone()
    }

    pub fn refresh_status(&self) -> ModelStatus {
        let models = paths::models_dir(&self.data_dir);
        let mut guard = self.state.lock().expect("model state lock");
        if !guard.running && guard.status.state != ModelState::Ready && base_model_ready(&models) {
            guard.status =
                ModelStatus::ready(cache_size_bytes(&models), cloning_model_ready(&models));
            let status = guard.status.clone();
            drop(guard);
            self.emit(&status);
            return status;
        }
        guard.status.clone()
    }

    pub fn prepare(&self) -> ModelStatus {
        let models = paths::models_dir(&self.data_dir);
        let mut guard = self.state.lock().expect("model state lock");
        if guard.running || guard.status.state == ModelState::Ready {
            return guard.status.clone();
        }
        guard.running = true;
        guard.status = ModelStatus::preparing(
            ModelStage::Downloading,
            cache_size_bytes(&models),
            cloning_model_ready(&models),
        );
        let status = guard.status.clone();
        drop(guard);
        self.emit(&status);
        let manager = self.clone();
        thread::spawn(move || manager.run_prepare());
        status
    }

    pub fn ensure_ready(&self) -> Result<(), AppError> {
        if self.refresh_status().state == ModelState::Ready {
            Ok(())
        } else {
            Err(AppError::model_not_ready())
        }
    }

    fn emit(&self, status: &ModelStatus) {
        if let Some(listener) = &self.listener {
            listener(status);
        }
    }

    fn set_stage(&self, stage: ModelStage) {
        let status = {
            let mut guard = self.state.lock().expect("model state lock");
            if !guard.running || guard.status.stage == Some(stage) {
                return;
            }
            guard.status.stage = Some(stage);
            guard.status.clone()
        };
        self.emit(&status);
    }

    fn update_downloaded_bytes(&self, bytes: u64) {
        let status = {
            let mut guard = self.state.lock().expect("model state lock");
            if !guard.running || guard.status.downloaded_bytes == bytes {
                return;
            }
            guard.status.downloaded_bytes = bytes;
            guard.status.clone()
        };
        self.emit(&status);
    }

    fn finish(&self, status: ModelStatus) -> ModelStatus {
        {
            let mut guard = self.state.lock().expect("model state lock");
            guard.running = false;
            guard.status = status.clone();
        }
        self.emit(&status);
        status
    }

    fn run_prepare(self) {
        let started = Instant::now();
        let models_dir = paths::models_dir(&self.data_dir);
        logger::info(
            "model_prepare_started",
            None,
            &[("cacheDir", json!(models_dir.to_string_lossy()))],
        );
        match self.prepare_inner(&models_dir) {
            Ok(()) => {
                let status = self.finish(ModelStatus::ready(
                    cache_size_bytes(&models_dir),
                    cloning_model_ready(&models_dir),
                ));
                logger::info(
                    "model_ready",
                    None,
                    &[
                        ("durationMs", json!(started.elapsed().as_millis() as u64)),
                        ("downloadedBytes", json!(status.downloaded_bytes)),
                        ("cloningReady", json!(status.cloning_ready)),
                    ],
                );
            }
            Err(error) => {
                let status = self.finish(ModelStatus::error(
                    cache_size_bytes(&models_dir),
                    cloning_model_ready(&models_dir),
                    "Couldn't download the voice model. Check your internet connection and try again.",
                ));
                logger::error(
                    "model_prepare_failed",
                    Some(&error),
                    &[
                        ("durationMs", json!(started.elapsed().as_millis() as u64)),
                        ("downloadedBytes", json!(status.downloaded_bytes)),
                    ],
                );
            }
        }
    }

    fn prepare_inner(&self, models_dir: &Path) -> Result<(), String> {
        paths::ensure_private_dir(
            models_dir,
            "Yappy model directory cannot be a symbolic link.",
        )
        .map_err(|error| error.detail_message().to_string())?;

        if let Some(legacy) = &self.legacy_dir {
            let needs_base = !base_model_ready(models_dir) && base_model_ready(legacy);
            let needs_cloning = !cloning_model_ready(models_dir) && cloning_model_ready(legacy);
            if needs_base || needs_cloning {
                logger::info(
                    "model_migrating",
                    None,
                    &[("from", json!(legacy.to_string_lossy()))],
                );
                migrate_models(legacy, models_dir)
                    .map_err(|error| format!("Could not migrate cached models: {error}"))?;
                logger::info(
                    "model_migrated",
                    None,
                    &[("cacheDir", json!(models_dir.to_string_lossy()))],
                );
            }
        }

        if base_model_ready(models_dir) {
            return Ok(());
        }

        let work_dir = std::env::temp_dir().join(format!("yappy-model-warmup-{}", Uuid::new_v4()));
        fs::create_dir_all(&work_dir)
            .map_err(|error| format!("Could not create warmup directory: {error}"))?;
        let result = self.run_warmup(models_dir, &work_dir);
        let _ = fs::remove_dir_all(&work_dir);
        result?;

        if !base_model_ready(models_dir) {
            return Err("Model files were not created in the Yappy model folder.".to_string());
        }
        Ok(())
    }

    fn run_warmup(&self, models_dir: &Path, work_dir: &Path) -> Result<(), String> {
        let env = runner::model_cache_env(&self.data_dir);
        let warm_wav = work_dir.join("warmup.wav");
        let tensor = work_dir.join("warmup.safetensors");
        let verify_wav = work_dir.join("verify.wav");

        let generate_args = runner::warmup_generate_args("Hello from Yappy.", "alba", &warm_wav);
        self.run_process(&generate_args, &env, models_dir, ModelStage::Downloading)?;
        if !is_non_empty_file(&warm_wav) {
            return Err("Warmup generation produced no audio file.".to_string());
        }

        let export_args = runner::warmup_export_args(&warm_wav, &tensor);
        match self.run_process(&export_args, &env, models_dir, ModelStage::Preparing) {
            Ok(()) if is_non_empty_file(&tensor) => {
                let verify_args = runner::generate_args(
                    "Ready.",
                    &tensor.to_string_lossy(),
                    &verify_wav,
                    0.3,
                    1.0,
                );
                if let Err(error) =
                    SystemRunner.run(&self.cli_path, &verify_args, &env, Duration::from_secs(120))
                {
                    logger::warn(
                        "model_cloning_verify_failed",
                        Some(&error.message),
                        &[("stderr", json!(error.stderr))],
                    );
                }
            }
            Ok(()) => {
                logger::warn(
                    "model_cloning_unavailable",
                    Some("Voice export produced no tensor."),
                    &[],
                );
            }
            Err(error) => {
                logger::warn("model_cloning_unavailable", Some(&error), &[]);
            }
        }
        Ok(())
    }

    fn run_process(
        &self,
        args: &[String],
        env: &[(OsString, OsString)],
        models_dir: &Path,
        initial_stage: ModelStage,
    ) -> Result<(), String> {
        self.set_stage(initial_stage);
        let mut child = Command::new(&self.cli_path)
            .args(args)
            .envs(
                env.iter()
                    .map(|(key, value)| (key.as_os_str(), value.as_os_str())),
            )
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|error| format!("Could not start Pocket TTS: {error}"))?;

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let last_activity = Arc::new(Mutex::new(Instant::now()));
        let stop = Arc::new(AtomicBool::new(false));
        let tail: Arc<Mutex<VecDeque<String>>> = Arc::new(Mutex::new(VecDeque::new()));

        let watcher = {
            let stop = Arc::clone(&stop);
            let models_dir = models_dir.to_path_buf();
            let manager = self.clone();
            let last_activity = Arc::clone(&last_activity);
            thread::spawn(move || {
                let mut last_bytes = 0;
                while !stop.load(Ordering::Relaxed) {
                    let bytes = cache_size_bytes(&models_dir);
                    if bytes != last_bytes {
                        last_bytes = bytes;
                        if let Ok(mut activity) = last_activity.lock() {
                            *activity = Instant::now();
                        }
                        manager.update_downloaded_bytes(bytes);
                    }
                    thread::sleep(CACHE_POLL_INTERVAL);
                }
            })
        };

        let stdout_reader = spawn_line_reader(
            stdout,
            self.clone(),
            Arc::clone(&last_activity),
            Arc::clone(&tail),
        );
        let stderr_reader = spawn_line_reader(
            stderr,
            self.clone(),
            Arc::clone(&last_activity),
            Arc::clone(&tail),
        );

        let started = Instant::now();
        let exit_status = loop {
            match child.try_wait() {
                Ok(Some(status)) => break status,
                Ok(None) => {
                    let inactive = last_activity
                        .lock()
                        .map(|activity| activity.elapsed())
                        .unwrap_or_default();
                    if started.elapsed() > WARMUP_TIMEOUT || inactive > WARMUP_INACTIVITY_TIMEOUT {
                        let _ = child.kill();
                        let _ = child.wait();
                        stop.store(true, Ordering::Relaxed);
                        let _ = watcher.join();
                        let _ = stdout_reader.join();
                        let _ = stderr_reader.join();
                        return Err(
                            "Pocket TTS took too long to prepare the voice model.".to_string()
                        );
                    }
                    thread::sleep(Duration::from_millis(50));
                }
                Err(error) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    stop.store(true, Ordering::Relaxed);
                    let _ = watcher.join();
                    let _ = stdout_reader.join();
                    let _ = stderr_reader.join();
                    return Err(format!("Could not wait for Pocket TTS: {error}"));
                }
            }
        };

        stop.store(true, Ordering::Relaxed);
        let _ = watcher.join();
        let _ = stdout_reader.join();
        let _ = stderr_reader.join();

        if exit_status.success() {
            return Ok(());
        }
        let details = tail
            .lock()
            .map(|lines| lines.iter().cloned().collect::<Vec<_>>().join(" | "))
            .unwrap_or_default();
        if details.is_empty() {
            Err(format!("Pocket TTS exited with {exit_status}."))
        } else {
            Err(format!("Pocket TTS failed: {details}"))
        }
    }
}

fn spawn_line_reader<R: Read + Send + 'static>(
    pipe: Option<R>,
    manager: ModelManager,
    last_activity: Arc<Mutex<Instant>>,
    tail: Arc<Mutex<VecDeque<String>>>,
) -> thread::JoinHandle<()> {
    thread::spawn(move || {
        let Some(pipe) = pipe else {
            return;
        };
        let reader = BufReader::new(pipe);
        for line in reader.lines() {
            let Ok(line) = line else {
                break;
            };
            if let Ok(mut activity) = last_activity.lock() {
                *activity = Instant::now();
            }
            if let Some(stage) = stage_from_line(&line) {
                manager.set_stage(stage);
            }
            if let Ok(mut lines) = tail.lock() {
                if lines.len() >= TAIL_LINES {
                    lines.pop_front();
                }
                lines.push_back(line);
            }
        }
    })
}

pub fn stage_from_line(line: &str) -> Option<ModelStage> {
    let lower = line.to_ascii_lowercase();
    if lower.contains("loading tokenizers") {
        Some(ModelStage::Loading)
    } else if lower.contains("prompting text took")
        || lower.contains("average generation step")
        || lower.contains("generated:")
        || lower.contains("results written")
        || lower.contains("encoding audio prompt")
        || lower.contains("prompting audio took")
    {
        Some(ModelStage::Preparing)
    } else {
        None
    }
}

pub fn base_model_ready(cache_dir: &Path) -> bool {
    has_snapshot_file(cache_dir, BASE_REPO_DIR, WEIGHTS_FILE)
        && has_snapshot_file(cache_dir, BASE_REPO_DIR, TOKENIZER_FILE)
}

pub fn cloning_model_ready(cache_dir: &Path) -> bool {
    has_snapshot_file(cache_dir, MODEL_REPO_DIR, WEIGHTS_FILE)
}

fn has_snapshot_file(cache_dir: &Path, repo_dir: &str, relative: &str) -> bool {
    let snapshots = cache_dir.join(repo_dir).join("snapshots");
    let Ok(entries) = fs::read_dir(&snapshots) else {
        return false;
    };
    for entry in entries.flatten() {
        let path = entry.path().join(relative);
        if is_non_empty_file(&path) {
            return true;
        }
    }
    false
}

pub fn cache_size_bytes(cache_dir: &Path) -> u64 {
    fn walk(dir: &Path) -> u64 {
        let Ok(entries) = fs::read_dir(dir) else {
            return 0;
        };
        let mut total = 0;
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(metadata) = fs::symlink_metadata(&path) else {
                continue;
            };
            if metadata.file_type().is_symlink() {
                continue;
            }
            if metadata.is_dir() {
                total += walk(&path);
            } else if metadata.is_file() {
                total += metadata.len();
            }
        }
        total
    }
    walk(cache_dir)
}

fn is_non_empty_file(path: &Path) -> bool {
    fs::metadata(path)
        .map(|metadata| metadata.is_file() && metadata.len() > 0)
        .unwrap_or(false)
}

fn migrate_models(legacy: &Path, target: &Path) -> Result<(), AppError> {
    paths::ensure_private_dir(target, "Yappy model directory cannot be a symbolic link.")?;
    for repo in [BASE_REPO_DIR, MODEL_REPO_DIR] {
        let source = legacy.join(repo);
        if !source.is_dir() {
            continue;
        }
        let destination = target.join(repo);
        remove_path(&destination)?;
        copy_dir_recursive(&source, &destination)?;
    }
    Ok(())
}

fn remove_path(path: &Path) -> Result<(), AppError> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_dir() => {
            fs::remove_file(path)?;
        }
        Ok(_) => {
            fs::remove_dir_all(path)?;
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error.into()),
    }
    Ok(())
}

fn copy_dir_recursive(source: &Path, target: &Path) -> Result<(), AppError> {
    fs::create_dir_all(target)?;
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        let source_path = entry.path();
        let target_path = target.join(entry.file_name());
        let metadata = fs::symlink_metadata(&source_path)?;
        if metadata.file_type().is_symlink() {
            let link = fs::read_link(&source_path)?;
            #[cfg(unix)]
            {
                std::os::unix::fs::symlink(&link, &target_path)?;
            }
            #[cfg(not(unix))]
            {
                let resolved = source_path
                    .parent()
                    .map(|parent| parent.join(&link))
                    .unwrap_or(link);
                if resolved.is_file() {
                    fs::copy(&resolved, &target_path)?;
                }
            }
        } else if metadata.is_dir() {
            copy_dir_recursive(&source_path, &target_path)?;
        } else {
            fs::copy(&source_path, &target_path)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_snapshot(cache: &Path, repo: &str, revision: &str, relative: &str, bytes: &[u8]) {
        let path = cache
            .join(repo)
            .join("snapshots")
            .join(revision)
            .join(relative);
        fs::create_dir_all(path.parent().expect("parent")).expect("dirs");
        fs::write(path, bytes).expect("file");
    }

    fn write_base_model(cache: &Path) {
        write_snapshot(cache, BASE_REPO_DIR, "rev-base", WEIGHTS_FILE, b"weights");
        write_snapshot(
            cache,
            BASE_REPO_DIR,
            "rev-base",
            TOKENIZER_FILE,
            b"tokenizer",
        );
    }

    fn write_cloning_model(cache: &Path) {
        write_snapshot(cache, MODEL_REPO_DIR, "rev-clone", WEIGHTS_FILE, b"clone");
    }

    #[test]
    fn detects_base_and_cloning_model_files() {
        let directory = tempfile::tempdir().expect("temp");
        let cache = directory.path().join("models");
        assert!(!base_model_ready(&cache));
        assert!(!cloning_model_ready(&cache));

        write_snapshot(&cache, BASE_REPO_DIR, "rev-base", WEIGHTS_FILE, b"weights");
        assert!(!base_model_ready(&cache));

        write_snapshot(&cache, BASE_REPO_DIR, "rev-base", TOKENIZER_FILE, b"");
        assert!(!base_model_ready(&cache));

        write_snapshot(
            &cache,
            BASE_REPO_DIR,
            "rev-base",
            TOKENIZER_FILE,
            b"tokenizer",
        );
        assert!(base_model_ready(&cache));
        assert!(!cloning_model_ready(&cache));

        write_cloning_model(&cache);
        assert!(cloning_model_ready(&cache));
    }

    #[test]
    fn sums_cache_bytes_without_double_counting_symlinks() {
        let directory = tempfile::tempdir().expect("temp");
        let cache = directory.path().join("models");
        write_base_model(&cache);
        assert_eq!(
            cache_size_bytes(&cache),
            (b"weights".len() + b"tokenizer".len()) as u64
        );

        #[cfg(unix)]
        {
            let snapshot = cache
                .join(BASE_REPO_DIR)
                .join("snapshots/rev-base")
                .join(WEIGHTS_FILE);
            fs::remove_file(&snapshot).expect("remove regular file");
            let blob = cache.join(BASE_REPO_DIR).join("blobs/blob-1");
            fs::create_dir_all(blob.parent().expect("blobs")).expect("blobs dir");
            fs::write(&blob, b"weights").expect("blob");
            std::os::unix::fs::symlink("../../../../blobs/blob-1", &snapshot).expect("symlink");
            assert!(base_model_ready(&cache));
            assert_eq!(
                cache_size_bytes(&cache),
                (b"weights".len() + b"tokenizer".len()) as u64
            );
        }
    }

    #[test]
    fn maps_pocket_tts_output_lines_to_stages() {
        assert_eq!(
            stage_from_line("INFO: Loading tokenizers json from hf://..."),
            Some(ModelStage::Loading)
        );
        assert_eq!(
            stage_from_line("INFO: Prompting text took 50 ms"),
            Some(ModelStage::Preparing)
        );
        assert_eq!(
            stage_from_line("INFO: Encoding audio prompt took 24 ms"),
            Some(ModelStage::Preparing)
        );
        assert_eq!(
            stage_from_line("INFO: Loading TTSModel weights from hf://..."),
            None
        );
        assert_eq!(stage_from_line("some unrelated output"), None);
    }

    #[test]
    fn migrates_models_from_the_legacy_hugging_face_cache() {
        let directory = tempfile::tempdir().expect("temp");
        let legacy = directory.path().join("legacy");
        let target = directory.path().join("yappy/models");
        write_base_model(&legacy);
        write_cloning_model(&legacy);

        let manager = ModelManager::with_legacy(
            directory.path().join("yappy"),
            PathBuf::from("/test/pocket-tts"),
            None,
            Some(legacy),
        );
        assert_eq!(manager.status().state, ModelState::Missing);

        let status = manager.prepare();
        assert_eq!(status.state, ModelState::Preparing);
        for _ in 0..200 {
            if manager.status().state == ModelState::Ready {
                break;
            }
            thread::sleep(Duration::from_millis(10));
        }
        let status = manager.status();
        assert_eq!(status.state, ModelState::Ready);
        assert!(status.cloning_ready);
        assert!(base_model_ready(&target));
        assert!(cloning_model_ready(&target));
    }

    #[test]
    fn reports_missing_models_until_they_exist() {
        let directory = tempfile::tempdir().expect("temp");
        let manager = ModelManager::with_legacy(
            directory.path().to_path_buf(),
            PathBuf::from("/test/pocket-tts"),
            None,
            None,
        );
        assert_eq!(manager.status().state, ModelState::Missing);
        assert_eq!(
            manager.ensure_ready().expect_err("not ready").code,
            crate::error::ErrorCode::ModelNotReady
        );

        write_base_model(&paths::models_dir(directory.path()));
        let status = manager.refresh_status();
        assert_eq!(status.state, ModelState::Ready);
        assert!(manager.ensure_ready().is_ok());
    }

    #[cfg(unix)]
    #[test]
    fn warmup_process_creates_models_and_emits_stages() {
        use std::os::unix::fs::PermissionsExt;

        let directory = tempfile::tempdir().expect("temp");
        let data_dir = directory.path().join("yappy");
        let script = directory.path().join("fake-pocket-tts");
        fs::write(
            &script,
            r#"#!/bin/sh
cmd="$1"
shift
if [ "$cmd" = "generate" ]; then
  voice=""
  out=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --voice) voice="$2"; shift 2 ;;
      --output-path) out="$2"; shift 2 ;;
      *) shift ;;
    esac
  done
  if [ "$voice" = "alba" ]; then
    dir="$HF_HUB_CACHE/models--kyutai--pocket-tts-without-voice-cloning/snapshots/rev-base/languages/english"
    mkdir -p "$dir"
    printf 'weights' > "$dir/model.safetensors"
    printf 'tokenizer' > "$dir/tokenizer.json"
  fi
  printf 'audio' > "$out"
  echo "INFO: Loading tokenizers json from test"
  echo "INFO: Prompting text took 1 ms"
  exit 0
fi
if [ "$cmd" = "export-voice" ]; then
  dir="$HF_HUB_CACHE/models--kyutai--pocket-tts/snapshots/rev-clone/languages/english"
  mkdir -p "$dir"
  printf 'clone' > "$dir/model.safetensors"
  printf 'tensor' > "$2"
  echo "INFO: Encoding audio prompt took 1 ms"
  exit 0
fi
exit 1
"#,
        )
        .expect("script");
        fs::set_permissions(&script, fs::Permissions::from_mode(0o700)).expect("chmod");

        let statuses: Arc<Mutex<Vec<ModelStatus>>> = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&statuses);
        let listener: StatusListener = Arc::new(move |status| {
            sink.lock().expect("statuses").push(status.clone());
        });
        let manager = ModelManager::with_legacy(data_dir, script, Some(listener), None);
        manager.prepare();
        for _ in 0..300 {
            if manager.status().state == ModelState::Ready {
                break;
            }
            thread::sleep(Duration::from_millis(10));
        }
        let status = manager.status();
        assert_eq!(status.state, ModelState::Ready);
        assert!(status.cloning_ready);
        let emitted = statuses.lock().expect("statuses");
        assert!(
            emitted
                .iter()
                .any(|entry| entry.state == ModelState::Preparing)
        );
        assert!(
            emitted
                .iter()
                .any(|entry| entry.stage == Some(ModelStage::Loading))
        );
        assert!(emitted.iter().any(|entry| entry.state == ModelState::Ready));
    }
}
