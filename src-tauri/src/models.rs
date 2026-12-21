use std::collections::VecDeque;
use std::ffi::OsString;
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::error::AppError;
use crate::runner::{self, PocketTtsRunner, SystemRunner};
use crate::{logger, paths};

pub const STATUS_EVENT: &str = "model-progress";
pub const MODEL_REPO_DIR: &str = "models--kyutai--pocket-tts";
pub const BASE_REPO_DIR: &str = "models--kyutai--pocket-tts-without-voice-cloning";
pub const MODEL_BUNDLE_URL: &str =
    "https://github.com/bikrantlabs/yappy/releases/download/models-v1/yappy-models.zip";
pub const MODEL_BUNDLE_BYTES: u64 = 492_054_522;
pub const MODEL_BUNDLE_SHA256: &str =
    "1df5f94878a3f2fad0dbb7cea1c5d4efbb1972ca0846a6901a3029abeab843b3";
const WEIGHTS_FILE: &str = "languages/english/model.safetensors";
const TOKENIZER_FILE: &str = "languages/english/tokenizer.json";
const EMBEDDINGS_DIR: &str = "languages/english/embeddings";
const PRESET_VOICE_COUNT: usize = 27;
const DOWNLOAD_CHUNK_BYTES: usize = 64 * 1024;
const PROGRESS_EMIT_INTERVAL: Duration = Duration::from_millis(200);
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
    pub total_bytes: u64,
    pub cloning_ready: bool,
    pub message: Option<String>,
}

impl ModelStatus {
    fn missing(downloaded_bytes: u64, total_bytes: u64, cloning_ready: bool) -> Self {
        Self {
            state: ModelState::Missing,
            stage: None,
            downloaded_bytes,
            total_bytes,
            cloning_ready,
            message: None,
        }
    }

    fn preparing(
        stage: ModelStage,
        downloaded_bytes: u64,
        total_bytes: u64,
        cloning_ready: bool,
    ) -> Self {
        Self {
            state: ModelState::Preparing,
            stage: Some(stage),
            downloaded_bytes,
            total_bytes,
            cloning_ready,
            message: None,
        }
    }

    fn ready(downloaded_bytes: u64, cloning_ready: bool) -> Self {
        Self {
            state: ModelState::Ready,
            stage: None,
            downloaded_bytes,
            total_bytes: downloaded_bytes,
            cloning_ready,
            message: None,
        }
    }

    fn error(downloaded_bytes: u64, cloning_ready: bool, message: impl Into<String>) -> Self {
        Self {
            state: ModelState::Error,
            stage: None,
            downloaded_bytes,
            total_bytes: downloaded_bytes,
            cloning_ready,
            message: Some(message.into()),
        }
    }
}

pub type StatusListener = Arc<dyn Fn(&ModelStatus) + Send + Sync>;

#[derive(Debug, Clone)]
struct BundleSpec {
    url: String,
    size: u64,
    sha256: String,
}

impl BundleSpec {
    fn production() -> Self {
        Self {
            url: MODEL_BUNDLE_URL.to_string(),
            size: MODEL_BUNDLE_BYTES,
            sha256: MODEL_BUNDLE_SHA256.to_string(),
        }
    }
}

struct ManagerState {
    status: ModelStatus,
    running: bool,
    verify_existing: bool,
}

#[derive(Clone)]
pub struct ModelManager {
    data_dir: PathBuf,
    cli_path: PathBuf,
    state: Arc<Mutex<ManagerState>>,
    listener: Option<StatusListener>,
    legacy_dir: Option<PathBuf>,
    bundle: BundleSpec,
    bundle_override: Option<PathBuf>,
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
        Self::with_bundle(
            data_dir,
            cli_path,
            listener,
            legacy_dir,
            BundleSpec::production(),
            None,
        )
    }

    fn with_bundle(
        data_dir: PathBuf,
        cli_path: PathBuf,
        listener: Option<StatusListener>,
        legacy_dir: Option<PathBuf>,
        bundle: BundleSpec,
        bundle_override: Option<PathBuf>,
    ) -> Self {
        let models = paths::models_dir(&data_dir);
        let archive = paths::model_archive_path(&data_dir);
        let ready = models_ready(&models);
        let cloned = cloning_model_ready(&models);
        let status = if ready {
            let bytes = cache_size_bytes(&models);
            ModelStatus::ready(bytes, cloned)
        } else {
            ModelStatus::missing(
                archive_part_size(&archive, bundle.size),
                bundle.size,
                cloned,
            )
        };
        Self {
            data_dir,
            cli_path,
            state: Arc::new(Mutex::new(ManagerState {
                status,
                running: false,
                verify_existing: false,
            })),
            listener,
            legacy_dir,
            bundle,
            bundle_override,
        }
    }

    pub fn status(&self) -> ModelStatus {
        self.state.lock().expect("model state lock").status.clone()
    }

    pub fn refresh_status(&self) -> ModelStatus {
        let models = paths::models_dir(&self.data_dir);
        let archive = paths::model_archive_path(&self.data_dir);
        let mut guard = self.state.lock().expect("model state lock");
        if !guard.running && guard.status.state != ModelState::Ready && models_ready(&models) {
            guard.status =
                ModelStatus::ready(cache_size_bytes(&models), cloning_model_ready(&models));
            let status = guard.status.clone();
            drop(guard);
            self.emit(&status);
            return status;
        }
        if !guard.running && guard.status.state == ModelState::Missing {
            let downloaded = archive_part_size(&archive, self.bundle.size);
            if guard.status.downloaded_bytes != downloaded {
                guard.status.downloaded_bytes = downloaded;
                guard.status.total_bytes = self.bundle.size;
                let status = guard.status.clone();
                drop(guard);
                self.emit(&status);
                return status;
            }
        }
        guard.status.clone()
    }

    pub fn prepare(&self) -> ModelStatus {
        let models = paths::models_dir(&self.data_dir);
        let archive = paths::model_archive_path(&self.data_dir);
        let mut guard = self.state.lock().expect("model state lock");
        if guard.running || guard.status.state == ModelState::Ready {
            return guard.status.clone();
        }
        let verify_existing = guard.status.state == ModelState::Error;
        guard.running = true;
        guard.verify_existing = verify_existing;
        guard.status = ModelStatus::preparing(
            ModelStage::Downloading,
            archive_part_size(&archive, self.bundle.size),
            self.bundle.size,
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

    fn update_progress(&self, downloaded_bytes: u64, total_bytes: u64) {
        let status = {
            let mut guard = self.state.lock().expect("model state lock");
            if !guard.running
                || (guard.status.downloaded_bytes == downloaded_bytes
                    && guard.status.total_bytes == total_bytes)
            {
                return;
            }
            guard.status.downloaded_bytes = downloaded_bytes;
            guard.status.total_bytes = total_bytes;
            guard.status.clone()
        };
        self.emit(&status);
    }

    fn update_downloaded_bytes(&self, bytes: u64) {
        let total = {
            let guard = self.state.lock().expect("model state lock");
            if !guard.running || guard.status.downloaded_bytes == bytes {
                return;
            }
            guard.status.total_bytes
        };
        self.update_progress(bytes, total);
    }

    fn finish(&self, status: ModelStatus) -> ModelStatus {
        {
            let mut guard = self.state.lock().expect("model state lock");
            guard.running = false;
            guard.verify_existing = false;
            guard.status = status.clone();
        }
        self.emit(&status);
        status
    }

    fn run_prepare(self) {
        let started = Instant::now();
        let models_dir = paths::models_dir(&self.data_dir);
        let verify_existing = {
            let guard = self.state.lock().expect("model state lock");
            guard.verify_existing
        };
        logger::info(
            "model_prepare_started",
            None,
            &[("cacheDir", json!(models_dir.to_string_lossy()))],
        );
        match self.prepare_inner(&models_dir, verify_existing) {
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

    fn prepare_inner(&self, models_dir: &Path, verify_existing: bool) -> Result<(), String> {
        paths::ensure_private_dir(
            models_dir,
            "Yappy model directory cannot be a symbolic link.",
        )
        .map_err(|error| error.detail_message().to_string())?;

        if let Some(legacy) = &self.legacy_dir {
            let needs_base = !base_model_ready(models_dir) && base_model_ready(legacy);
            let needs_cloning = !cloning_model_ready(models_dir) && cloning_model_ready(legacy);
            let needs_voices = !preset_voices_ready(models_dir) && preset_voices_ready(legacy);
            if needs_base || needs_cloning || needs_voices {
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

        let already_ready = models_ready(models_dir);
        if already_ready && !verify_existing {
            let bytes = cache_size_bytes(models_dir);
            self.update_progress(bytes, bytes);
            return Ok(());
        }

        if !already_ready {
            let archive = self.ensure_bundle_archive()?;
            self.extract_bundle(&archive, models_dir)?;
            if !models_ready(models_dir) {
                return Err("Model files were not created in the Yappy model folder.".to_string());
            }
            if self.bundle_override.is_none() {
                let _ = fs::remove_file(&archive);
            }
        }

        let work_dir = std::env::temp_dir().join(format!("yappy-model-warmup-{}", Uuid::new_v4()));
        fs::create_dir_all(&work_dir)
            .map_err(|error| format!("Could not create warmup directory: {error}"))?;
        let result = self.run_warmup(models_dir, &work_dir);
        let _ = fs::remove_dir_all(&work_dir);
        result?;

        if !models_ready(models_dir) {
            return Err("Model files were not created in the Yappy model folder.".to_string());
        }
        Ok(())
    }

    fn ensure_bundle_archive(&self) -> Result<PathBuf, String> {
        if let Some(override_path) = &self.bundle_override {
            verify_bundle_file(override_path, &self.bundle)?;
            return Ok(override_path.clone());
        }

        let archive = paths::model_archive_path(&self.data_dir);
        paths::ensure_private_dir(
            &self.data_dir,
            "Yappy data directory cannot be a symbolic link.",
        )
        .map_err(|error| error.detail_message().to_string())?;
        paths::reject_symlink(&archive, "Yappy model archive cannot be a symbolic link.")
            .map_err(|error| error.detail_message().to_string())?;

        if archive.is_file() {
            let length = fs::metadata(&archive).map(|meta| meta.len()).unwrap_or(0);
            if length == self.bundle.size {
                match verify_bundle_file(&archive, &self.bundle) {
                    Ok(()) => {
                        logger::info("model_bundle_reused", None, &[("bytes", json!(length))]);
                        return Ok(archive);
                    }
                    Err(error) => {
                        logger::warn("model_bundle_invalid", Some(&error), &[]);
                        let _ = fs::remove_file(&archive);
                    }
                }
            } else if length > self.bundle.size {
                let _ = fs::remove_file(&archive);
            }
        }

        self.download_bundle(&archive)?;
        if let Err(error) = verify_bundle_file(&archive, &self.bundle) {
            let _ = fs::remove_file(&archive);
            return Err(error);
        }
        Ok(archive)
    }

    fn download_bundle(&self, archive: &Path) -> Result<(), String> {
        let existing = fs::metadata(archive)
            .map(|meta| meta.len())
            .unwrap_or(0)
            .min(self.bundle.size);
        self.update_progress(existing, self.bundle.size);
        logger::info(
            "model_download_started",
            None,
            &[
                ("url", json!(self.bundle.url)),
                ("existingBytes", json!(existing)),
                ("totalBytes", json!(self.bundle.size)),
            ],
        );

        let agent: ureq::Agent = ureq::Agent::config_builder()
            .http_status_as_error(false)
            .timeout_connect(Some(Duration::from_secs(30)))
            .timeout_per_read(Some(Duration::from_secs(60)))
            .user_agent(concat!("Yappy/", env!("CARGO_PKG_VERSION")))
            .tls_config(
                ureq::tls::TlsConfig::builder()
                    .provider(ureq::tls::TlsProvider::NativeTls)
                    .build(),
            )
            .build()
            .into();
        let mut request = agent.get(&self.bundle.url);
        if existing > 0 {
            request = request.header("Range", &format!("bytes={existing}-"));
        }
        let mut response = request
            .call()
            .map_err(|error| format!("Could not start the model download: {error}"))?;
        let status = response.status().as_u16();
        let append = match (existing > 0, status) {
            (true, 206) => true,
            (_, 200) => false,
            (_, 416) if existing == self.bundle.size => return Ok(()),
            _ => return Err(format!("Model download failed with HTTP {status}.")),
        };

        let mut file = if append {
            OpenOptions::new()
                .append(true)
                .open(archive)
                .map_err(|error| format!("Could not open the partial model download: {error}"))?
        } else {
            OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(archive)
                .map_err(|error| format!("Could not create the model download file: {error}"))?
        };
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(archive, fs::Permissions::from_mode(0o600));
        }

        let mut downloaded = if append { existing } else { 0 };
        self.update_progress(downloaded, self.bundle.size);
        let mut reader = response.body_mut().as_reader();
        let mut buffer = [0u8; DOWNLOAD_CHUNK_BYTES];
        let mut last_emit = Instant::now();
        loop {
            let read = reader
                .read(&mut buffer)
                .map_err(|error| format!("Model download was interrupted: {error}"))?;
            if read == 0 {
                break;
            }
            downloaded += read as u64;
            if downloaded > self.bundle.size {
                return Err("Model download was larger than expected.".to_string());
            }
            file.write_all(&buffer[..read])
                .map_err(|error| format!("Could not write the model download: {error}"))?;
            if last_emit.elapsed() >= PROGRESS_EMIT_INTERVAL {
                last_emit = Instant::now();
                self.update_progress(downloaded, self.bundle.size);
            }
        }
        file.flush()
            .map_err(|error| format!("Could not finish the model download: {error}"))?;
        drop(file);
        self.update_progress(downloaded, self.bundle.size);

        if downloaded < self.bundle.size {
            return Err(format!(
                "Model download stopped early at {downloaded} of {} bytes.",
                self.bundle.size
            ));
        }
        logger::info(
            "model_download_completed",
            None,
            &[("downloadedBytes", json!(downloaded))],
        );
        Ok(())
    }

    fn extract_bundle(&self, archive_path: &Path, models_dir: &Path) -> Result<(), String> {
        self.set_stage(ModelStage::Loading);
        let file = File::open(archive_path)
            .map_err(|error| format!("Could not open the model archive: {error}"))?;
        let mut archive = zip::ZipArchive::new(file)
            .map_err(|error| format!("Could not read the model archive: {error}"))?;
        let total_bytes: u64 = (0..archive.len())
            .filter_map(|index| archive.by_index(index).ok().map(|entry| entry.size()))
            .sum();
        self.update_progress(0, total_bytes);

        let mut extracted_bytes: u64 = 0;
        let mut last_emit = Instant::now();
        for index in 0..archive.len() {
            let mut entry = archive.by_index(index).map_err(|error| {
                format!("Could not read a file from the model archive: {error}")
            })?;
            if entry.is_dir() {
                continue;
            }
            if let Some(mode) = entry.unix_mode()
                && mode & 0o170000 == 0o120000
            {
                return Err("Model archive contains an unsupported symbolic link.".to_string());
            }
            let name = entry
                .name()
                .map_err(|error| format!("Could not read a model archive path: {error}"))?
                .into_owned();
            let relative = sanitize_archive_path(&name)?;
            let destination = models_dir.join(&relative);
            if !paths::is_within_dir(models_dir, &destination) {
                return Err("Model archive contains an unsafe path.".to_string());
            }
            if let Some(parent) = destination.parent() {
                paths::ensure_private_dir(
                    parent,
                    "Yappy model directory cannot be a symbolic link.",
                )
                .map_err(|error| error.detail_message().to_string())?;
            }
            paths::reject_symlink(&destination, "Yappy model files cannot be symbolic links.")
                .map_err(|error| error.detail_message().to_string())?;
            let entry_size = entry.size();
            let mut output = OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(&destination)
                .map_err(|error| format!("Could not create a model file: {error}"))?;
            std::io::copy(&mut entry, &mut output)
                .map_err(|error| format!("Could not unpack the model archive: {error}"))?;
            output
                .flush()
                .map_err(|error| format!("Could not finish writing a model file: {error}"))?;
            extracted_bytes += entry_size;
            if last_emit.elapsed() >= PROGRESS_EMIT_INTERVAL {
                last_emit = Instant::now();
                self.update_progress(extracted_bytes.min(total_bytes), total_bytes);
            }
        }
        self.update_progress(extracted_bytes.min(total_bytes), total_bytes);
        logger::info(
            "model_bundle_extracted",
            None,
            &[
                ("entries", json!(archive.len())),
                ("extractedBytes", json!(extracted_bytes)),
            ],
        );
        Ok(())
    }

    fn run_warmup(&self, models_dir: &Path, work_dir: &Path) -> Result<(), String> {
        let env = runner::model_cache_env(&self.data_dir);
        let warm_wav = work_dir.join("warmup.wav");
        let tensor = work_dir.join("warmup.safetensors");
        let verify_wav = work_dir.join("verify.wav");

        let generate_args = runner::warmup_generate_args("Hello from Yappy.", "alba", &warm_wav);
        self.run_process(&generate_args, &env, models_dir, ModelStage::Loading)?;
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
        let mut command = Command::new(&self.cli_path);
        command
            .args(args)
            .envs(
                env.iter()
                    .map(|(key, value)| (key.as_os_str(), value.as_os_str())),
            )
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        crate::runner::configure_background_command(&mut command);
        let mut child = command
            .spawn()
            .map_err(|error| format!("Could not start the speech engine: {error}"))?;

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
                            "The speech engine took too long to prepare the voice model."
                                .to_string(),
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
                    return Err(format!("Could not wait for the speech engine: {error}"));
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
            Err(format!("The speech engine exited with {exit_status}."))
        } else {
            Err(format!("The speech engine failed: {details}"))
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

pub fn preset_voices_ready(cache_dir: &Path) -> bool {
    let snapshots = cache_dir.join(BASE_REPO_DIR).join("snapshots");
    let Ok(entries) = fs::read_dir(&snapshots) else {
        return false;
    };
    for entry in entries.flatten() {
        let embeddings = entry.path().join(EMBEDDINGS_DIR);
        let Ok(files) = fs::read_dir(&embeddings) else {
            continue;
        };
        let count = files
            .flatten()
            .filter(|file| {
                let path = file.path();
                path.extension().and_then(|ext| ext.to_str()) == Some("safetensors")
                    && is_non_empty_file(&path)
            })
            .count();
        if count >= PRESET_VOICE_COUNT {
            return true;
        }
    }
    false
}

pub fn models_ready(cache_dir: &Path) -> bool {
    base_model_ready(cache_dir) && cloning_model_ready(cache_dir) && preset_voices_ready(cache_dir)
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

fn archive_part_size(archive: &Path, expected_size: u64) -> u64 {
    fs::metadata(archive)
        .map(|meta| {
            if meta.is_file() && meta.len() <= expected_size {
                meta.len()
            } else {
                0
            }
        })
        .unwrap_or(0)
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

fn sanitize_archive_path(name: &str) -> Result<PathBuf, String> {
    if name.contains('\\') || name.starts_with('/') {
        return Err("Model archive contains an unsafe path.".to_string());
    }
    let mut components = Path::new(name).components();
    match components.next() {
        Some(Component::Normal(first)) if first.to_str() == Some("models") => {}
        _ => return Err("Model archive has an unexpected layout.".to_string()),
    }
    let mut relative = PathBuf::new();
    for component in components {
        match component {
            Component::Normal(part) => relative.push(part),
            _ => return Err("Model archive contains an unsafe path.".to_string()),
        }
    }
    if relative.as_os_str().is_empty() {
        return Err("Model archive contains an empty path.".to_string());
    }
    Ok(relative)
}

fn verify_bundle_file(path: &Path, bundle: &BundleSpec) -> Result<(), String> {
    let metadata = fs::metadata(path)
        .map_err(|error| format!("Could not read the downloaded model archive: {error}"))?;
    if !metadata.is_file() {
        return Err("The model archive is not a file.".to_string());
    }
    if metadata.len() != bundle.size {
        return Err(format!(
            "Model archive size mismatch: expected {} bytes, found {}.",
            bundle.size,
            metadata.len()
        ));
    }
    let mut file =
        File::open(path).map_err(|error| format!("Could not open the model archive: {error}"))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 1024 * 1024];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|error| format!("Could not read the model archive: {error}"))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    let digest: String = hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    if !digest.eq_ignore_ascii_case(&bundle.sha256) {
        return Err(format!(
            "Model archive checksum mismatch: expected {}, got {}.",
            bundle.sha256, digest
        ));
    }
    Ok(())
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

    fn write_preset_voices(cache: &Path) {
        for index in 0..PRESET_VOICE_COUNT {
            write_snapshot(
                cache,
                BASE_REPO_DIR,
                "rev-base",
                &format!("{EMBEDDINGS_DIR}/voice-{index}.safetensors"),
                b"voice",
            );
        }
    }

    fn write_complete_model(cache: &Path) {
        write_base_model(cache);
        write_cloning_model(cache);
        write_preset_voices(cache);
    }

    fn make_bundle_zip(directory: &Path, extra_entry: Option<(&str, &[u8])>) -> PathBuf {
        let path = directory.join("yappy-models.zip");
        let file = File::create(&path).expect("zip file");
        let mut writer = zip::ZipWriter::new(file);
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        let base = format!("models/{BASE_REPO_DIR}/snapshots/rev-base");
        let clone = format!("models/{MODEL_REPO_DIR}/snapshots/rev-clone");
        let mut entries: Vec<(String, Vec<u8>)> = vec![
            (format!("{base}/{WEIGHTS_FILE}"), b"weights".to_vec()),
            (format!("{base}/{TOKENIZER_FILE}"), b"tokenizer".to_vec()),
            (format!("{clone}/{WEIGHTS_FILE}"), b"clone".to_vec()),
        ];
        for index in 0..PRESET_VOICE_COUNT {
            entries.push((
                format!("{base}/{EMBEDDINGS_DIR}/voice-{index}.safetensors"),
                b"voice".to_vec(),
            ));
        }
        if let Some((name, bytes)) = extra_entry {
            entries.push((name.to_string(), bytes.to_vec()));
        }
        for (name, bytes) in entries {
            writer.start_file(name, options).expect("start file");
            writer.write_all(&bytes).expect("write file");
        }
        writer.finish().expect("finish zip");
        path
    }

    fn bundle_spec_for(path: &Path) -> BundleSpec {
        let bytes = fs::read(path).expect("bundle bytes");
        let digest: String = Sha256::digest(&bytes)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        BundleSpec {
            url: "http://127.0.0.1:9/models.zip".to_string(),
            size: bytes.len() as u64,
            sha256: digest,
        }
    }

    #[cfg(unix)]
    fn write_fake_cli(directory: &Path) -> PathBuf {
        let script = directory.join("fake-speech-engine");
        fs::write(
            &script,
            r#"#!/bin/sh
cmd="$1"
shift
if [ "$cmd" = "generate" ]; then
  out=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --output-path) out="$2"; shift 2 ;;
      *) shift ;;
    esac
  done
  printf 'audio' > "$out"
  echo "INFO: Loading tokenizers json from test"
  echo "INFO: Prompting text took 1 ms"
  exit 0
fi
if [ "$cmd" = "export-voice" ]; then
  printf 'tensor' > "$2"
  echo "INFO: Encoding audio prompt took 1 ms"
  exit 0
fi
exit 1
"#,
        )
        .expect("script");
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&script, fs::Permissions::from_mode(0o700)).expect("chmod");
        }
        script
    }

    #[cfg(windows)]
    fn write_fake_cli(directory: &Path) -> PathBuf {
        let script = directory.join("fake-speech-engine.cmd");
        let contents = r#"@echo off
setlocal
set "cmd=%~1"
shift
if "%cmd%"=="generate" goto generate
if "%cmd%"=="export-voice" goto export
exit /b 1

:generate
:genloop
if "%~1"=="" goto genend
if "%~1"=="--output-path" goto genout
shift
goto genloop
:genout
echo audio>"%~2"
shift
shift
goto genloop
:genend
echo INFO: Loading tokenizers json from test
echo INFO: Prompting text took 1 ms
exit /b 0

:export
echo tensor>"%~2"
echo INFO: Encoding audio prompt took 1 ms
exit /b 0
"#
        .replace('\n', "\r\n");
        fs::write(&script, contents).expect("script");
        script
    }

    fn wait_until_settled(manager: &ModelManager) -> ModelStatus {
        for _ in 0..600 {
            let status = manager.status();
            if status.state != ModelState::Preparing {
                return status;
            }
            thread::sleep(Duration::from_millis(10));
        }
        manager.status()
    }

    #[test]
    fn detects_base_cloning_and_preset_voice_files() {
        let directory = tempfile::tempdir().expect("temp");
        let cache = directory.path().join("models");
        assert!(!base_model_ready(&cache));
        assert!(!cloning_model_ready(&cache));
        assert!(!preset_voices_ready(&cache));
        assert!(!models_ready(&cache));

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
        assert!(!models_ready(&cache));

        write_cloning_model(&cache);
        assert!(cloning_model_ready(&cache));
        assert!(!models_ready(&cache));

        for index in 0..PRESET_VOICE_COUNT - 1 {
            write_snapshot(
                &cache,
                BASE_REPO_DIR,
                "rev-base",
                &format!("{EMBEDDINGS_DIR}/voice-{index}.safetensors"),
                b"voice",
            );
        }
        assert!(!preset_voices_ready(&cache));
        write_snapshot(
            &cache,
            BASE_REPO_DIR,
            "rev-base",
            &format!("{EMBEDDINGS_DIR}/voice-last.safetensors"),
            b"voice",
        );
        assert!(preset_voices_ready(&cache));
        assert!(models_ready(&cache));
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
    fn maps_speech_engine_output_lines_to_stages() {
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
    fn sanitizes_archive_paths_and_rejects_traversal() {
        assert_eq!(
            sanitize_archive_path("models/repo/snapshots/rev/file.bin").expect("safe path"),
            PathBuf::from("repo/snapshots/rev/file.bin")
        );
        assert!(sanitize_archive_path("models/../evil").is_err());
        assert!(sanitize_archive_path("models/repo/../../evil").is_err());
        assert!(sanitize_archive_path("/models/repo/file").is_err());
        assert!(sanitize_archive_path("other/repo/file").is_err());
        assert!(sanitize_archive_path("models\\repo\\file").is_err());
        assert!(sanitize_archive_path("models").is_err());
    }

    #[test]
    fn verifies_bundle_size_and_checksum() {
        let directory = tempfile::tempdir().expect("temp");
        let file = directory.path().join("bundle.zip");
        fs::write(&file, b"hello bundle").expect("bundle");
        let digest: String = Sha256::digest(b"hello bundle")
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        let spec = BundleSpec {
            url: "http://example.invalid".to_string(),
            size: 12,
            sha256: digest,
        };
        verify_bundle_file(&file, &spec).expect("valid bundle");

        let wrong_size = BundleSpec {
            size: 13,
            ..spec.clone()
        };
        assert!(verify_bundle_file(&file, &wrong_size).is_err());

        let wrong_hash = BundleSpec {
            sha256: "0".repeat(64),
            ..spec
        };
        assert!(verify_bundle_file(&file, &wrong_hash).is_err());
    }

    #[test]
    fn migrates_models_from_the_legacy_hugging_face_cache() {
        let directory = tempfile::tempdir().expect("temp");
        let legacy = directory.path().join("legacy");
        let target = directory.path().join("yappy/models");
        write_complete_model(&legacy);

        let manager = ModelManager::with_legacy(
            directory.path().join("yappy"),
            PathBuf::from("/test/speech-engine"),
            None,
            Some(legacy),
        );
        assert_eq!(manager.status().state, ModelState::Missing);

        let status = manager.prepare();
        assert_eq!(status.state, ModelState::Preparing);
        let status = wait_until_settled(&manager);
        assert_eq!(status.state, ModelState::Ready);
        assert!(status.cloning_ready);
        assert!(base_model_ready(&target));
        assert!(cloning_model_ready(&target));
        assert!(preset_voices_ready(&target));
    }

    #[test]
    fn reports_missing_models_until_they_exist() {
        let directory = tempfile::tempdir().expect("temp");
        let manager = ModelManager::with_legacy(
            directory.path().to_path_buf(),
            PathBuf::from("/test/speech-engine"),
            None,
            None,
        );
        assert_eq!(manager.status().state, ModelState::Missing);
        assert_eq!(
            manager.ensure_ready().expect_err("not ready").code,
            crate::error::ErrorCode::ModelNotReady
        );

        write_complete_model(&paths::models_dir(directory.path()));
        let status = manager.refresh_status();
        assert_eq!(status.state, ModelState::Ready);
        assert!(manager.ensure_ready().is_ok());
    }

    #[test]
    fn extracts_local_bundle_and_runs_warmup_with_offline_env() {
        let directory = tempfile::tempdir().expect("temp");
        let data_dir = directory.path().join("yappy");
        let zip_path = make_bundle_zip(directory.path(), None);
        let spec = bundle_spec_for(&zip_path);
        let script = write_fake_cli(directory.path());

        let statuses: Arc<Mutex<Vec<ModelStatus>>> = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&statuses);
        let listener: StatusListener = Arc::new(move |status| {
            sink.lock().expect("statuses").push(status.clone());
        });
        let manager = ModelManager::with_bundle(
            data_dir.clone(),
            script,
            Some(listener),
            None,
            spec,
            Some(zip_path),
        );
        manager.prepare();
        let status = wait_until_settled(&manager);
        assert_eq!(status.state, ModelState::Ready);
        assert!(status.cloning_ready);
        assert!(models_ready(&paths::models_dir(&data_dir)));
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
        assert!(
            emitted
                .iter()
                .any(|entry| entry.stage == Some(ModelStage::Preparing))
        );
        assert!(emitted.iter().any(|entry| entry.state == ModelState::Ready));
        assert!(emitted.iter().all(|entry| entry.total_bytes > 0));
    }

    #[test]
    fn downloads_bundle_over_http_and_removes_the_archive() {
        use std::net::TcpListener;

        let directory = tempfile::tempdir().expect("temp");
        let data_dir = directory.path().join("yappy");
        let zip_path = make_bundle_zip(directory.path(), None);
        let bytes = Arc::new(fs::read(&zip_path).expect("zip bytes"));
        let mut spec = bundle_spec_for(&zip_path);

        let listener = TcpListener::bind("127.0.0.1:0").expect("listener");
        let address = listener.local_addr().expect("address");
        let served = Arc::clone(&bytes);
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept");
            let mut request = [0u8; 2048];
            let _ = stream.read(&mut request);
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                served.len()
            );
            stream.write_all(header.as_bytes()).expect("header");
            stream.write_all(&served).expect("body");
        });
        spec.url = format!("http://{address}/yappy-models.zip");

        let script = write_fake_cli(directory.path());
        let manager = ModelManager::with_bundle(data_dir.clone(), script, None, None, spec, None);
        manager.prepare();
        let status = wait_until_settled(&manager);
        server.join().expect("server");
        assert_eq!(status.state, ModelState::Ready);
        assert!(models_ready(&paths::models_dir(&data_dir)));
        assert!(!paths::model_archive_path(&data_dir).exists());
    }

    #[test]
    fn resumes_partial_bundle_download_with_range() {
        use std::net::TcpListener;

        let directory = tempfile::tempdir().expect("temp");
        let data_dir = directory.path().join("yappy");
        let zip_path = make_bundle_zip(directory.path(), None);
        let bytes = Arc::new(fs::read(&zip_path).expect("zip bytes"));
        let mut spec = bundle_spec_for(&zip_path);
        let split = bytes.len() / 2;
        fs::create_dir_all(&data_dir).expect("data dir");
        fs::write(paths::model_archive_path(&data_dir), &bytes[..split]).expect("partial archive");

        let listener = TcpListener::bind("127.0.0.1:0").expect("listener");
        let address = listener.local_addr().expect("address");
        let served = Arc::clone(&bytes);
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept");
            let mut request = [0u8; 2048];
            let read = stream.read(&mut request).expect("request");
            let request = String::from_utf8_lossy(&request[..read]);
            assert!(
                request
                    .to_ascii_lowercase()
                    .contains(&format!("range: bytes={split}-"))
            );
            let body = &served[split..];
            let header = format!(
                "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {split}-{}/{}\r\nConnection: close\r\n\r\n",
                body.len(),
                served.len() - 1,
                served.len()
            );
            stream.write_all(header.as_bytes()).expect("header");
            stream.write_all(body).expect("body");
        });
        spec.url = format!("http://{address}/yappy-models.zip");

        let script = write_fake_cli(directory.path());
        let manager = ModelManager::with_bundle(data_dir.clone(), script, None, None, spec, None);
        manager.prepare();
        let status = wait_until_settled(&manager);
        server.join().expect("server");
        assert_eq!(status.state, ModelState::Ready);
        assert!(models_ready(&paths::models_dir(&data_dir)));
        assert!(!paths::model_archive_path(&data_dir).exists());
    }

    #[test]
    fn fails_prepare_when_bundle_checksum_does_not_match() {
        let directory = tempfile::tempdir().expect("temp");
        let data_dir = directory.path().join("yappy");
        let zip_path = make_bundle_zip(directory.path(), None);
        let mut spec = bundle_spec_for(&zip_path);
        spec.sha256 = "0".repeat(64);
        let script = write_fake_cli(directory.path());
        let manager = ModelManager::with_bundle(data_dir, script, None, None, spec, Some(zip_path));
        manager.prepare();
        let status = wait_until_settled(&manager);
        assert_eq!(status.state, ModelState::Error);
    }

    #[test]
    fn rejects_archives_with_unsafe_paths() {
        let directory = tempfile::tempdir().expect("temp");
        let data_dir = directory.path().join("yappy");
        let zip_path = make_bundle_zip(directory.path(), Some(("models/../evil.txt", b"bad")));
        let spec = bundle_spec_for(&zip_path);
        let script = write_fake_cli(directory.path());
        let manager =
            ModelManager::with_bundle(data_dir.clone(), script, None, None, spec, Some(zip_path));
        manager.prepare();
        let status = wait_until_settled(&manager);
        assert_eq!(status.state, ModelState::Error);
        assert!(!data_dir.join("evil.txt").exists());
    }
}
