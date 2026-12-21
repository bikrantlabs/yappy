use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use chrono::{DateTime, Local};
use serde_json::{Value, json};

use crate::error::AppError;
use crate::paths;

pub const DEFAULT_MAX_LOG_BYTES: u64 = 10 * 1024 * 1024;
pub const DEFAULT_MAX_LOG_FILES: usize = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum LogLevel {
    Debug,
    Info,
    Warn,
    Error,
}

impl LogLevel {
    pub fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "trace" | "debug" => Some(Self::Debug),
            "info" => Some(Self::Info),
            "warn" | "warning" => Some(Self::Warn),
            "error" | "fatal" => Some(Self::Error),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Debug => "debug",
            Self::Info => "info",
            Self::Warn => "warn",
            Self::Error => "error",
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct LoggerOptions {
    pub level: LogLevel,
    pub max_bytes: u64,
    pub max_files: usize,
}

impl Default for LoggerOptions {
    fn default() -> Self {
        Self {
            level: std::env::var("YAPPY_LOG_LEVEL")
                .ok()
                .and_then(|value| LogLevel::parse(&value))
                .unwrap_or(LogLevel::Info),
            max_bytes: DEFAULT_MAX_LOG_BYTES,
            max_files: DEFAULT_MAX_LOG_FILES,
        }
    }
}

struct LogState {
    file: Option<File>,
    current_path: PathBuf,
    size: u64,
    date: String,
}

pub struct AppLogger {
    state: Mutex<LogState>,
    level: LogLevel,
    max_bytes: u64,
    max_files: usize,
    today: Arc<dyn Fn() -> String + Send + Sync>,
}

fn current_local_date() -> String {
    Local::now().format("%Y-%m-%d").to_string()
}

fn date_from_system_time(time: std::time::SystemTime) -> String {
    let date_time: DateTime<Local> = time.into();
    date_time.format("%Y-%m-%d").to_string()
}

fn backup_path(current: &Path, index: usize) -> PathBuf {
    let mut name = current.as_os_str().to_os_string();
    name.push(format!(".{index}"));
    PathBuf::from(name)
}

fn open_current_file(path: &Path) -> Result<File, AppError> {
    paths::reject_symlink(path, "Yappy log files cannot be symbolic links.")?;
    let mut options = OpenOptions::new();
    options.create(true).append(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let file = options.open(path)?;
    paths::set_private_file_permissions(path)?;
    Ok(file)
}

fn format_record(
    level: LogLevel,
    event: &str,
    message: Option<&str>,
    fields: &[(&str, Value)],
) -> String {
    let now = chrono::Utc::now();
    let mut record = serde_json::Map::new();
    record.insert("level".into(), json!(level.as_str()));
    record.insert("time".into(), json!(now.timestamp_millis()));
    record.insert(
        "timestamp".into(),
        json!(now.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)),
    );
    record.insert("event".into(), json!(event));
    if let Some(message) = message {
        record.insert("msg".into(), json!(message));
    }
    for (key, value) in fields {
        record.insert((*key).to_string(), value.clone());
    }
    let mut line = Value::Object(record).to_string();
    line.push('\n');
    line
}

impl AppLogger {
    pub fn new(data_dir: &Path) -> Result<Self, AppError> {
        Self::with_options(data_dir, LoggerOptions::default())
    }

    pub fn with_options(data_dir: &Path, options: LoggerOptions) -> Result<Self, AppError> {
        Self::with_day_source(data_dir, options, Arc::new(current_local_date))
    }

    fn with_day_source(
        data_dir: &Path,
        options: LoggerOptions,
        today: Arc<dyn Fn() -> String + Send + Sync>,
    ) -> Result<Self, AppError> {
        paths::ensure_private_dir(data_dir, "Yappy data directory cannot be a symbolic link.")?;
        let log_directory = paths::logs_dir(data_dir);
        paths::ensure_private_dir(
            &log_directory,
            "Yappy log directory cannot be a symbolic link.",
        )?;

        let current_path = log_directory.join("yappy.log");
        let file = open_current_file(&current_path)?;
        let metadata = fs::metadata(&current_path)?;
        let date = if metadata.len() > 0 {
            metadata
                .modified()
                .ok()
                .map(date_from_system_time)
                .unwrap_or_else(|| today())
        } else {
            today()
        };

        Ok(Self {
            state: Mutex::new(LogState {
                file: Some(file),
                current_path,
                size: metadata.len(),
                date,
            }),
            level: options.level,
            max_bytes: options.max_bytes,
            max_files: options.max_files.max(1),
            today,
        })
    }

    pub fn log(
        &self,
        level: LogLevel,
        event: &str,
        message: Option<&str>,
        fields: &[(&str, Value)],
    ) {
        if level < self.level {
            return;
        }
        let line = format_record(level, event, message, fields);
        let Ok(mut state) = self.state.lock() else {
            return;
        };
        if let Err(error) = self.write_locked(&mut state, &line) {
            eprintln!("[yappy] could not write log: {}", error.detail_message());
        }
    }

    fn write_locked(&self, state: &mut LogState, line: &str) -> Result<(), AppError> {
        let today = (self.today)();
        let line_bytes = line.len() as u64;
        let should_rotate =
            state.date != today || (state.size > 0 && state.size + line_bytes > self.max_bytes);
        if should_rotate {
            self.rotate(state, &today)?;
        }

        let file = state
            .file
            .as_mut()
            .ok_or_else(|| AppError::internal("log file is closed"))?;
        file.write_all(line.as_bytes())?;
        file.flush()?;
        state.size += line_bytes;
        state.date = today;
        Ok(())
    }

    fn rotate(&self, state: &mut LogState, today: &str) -> Result<(), AppError> {
        state.file.take();
        let current = state.current_path.clone();

        if self.max_files <= 1 {
            if current.exists() {
                fs::remove_file(&current)?;
            }
        } else {
            let oldest = backup_path(&current, self.max_files - 1);
            if oldest.exists() {
                fs::remove_file(&oldest)?;
            }
            for index in (1..self.max_files - 1).rev() {
                let from = backup_path(&current, index);
                let to = backup_path(&current, index + 1);
                if from.exists() {
                    fs::rename(from, to)?;
                }
            }
            if current.exists() {
                fs::rename(&current, backup_path(&current, 1))?;
            }
        }

        let file = open_current_file(&current)?;
        state.file = Some(file);
        state.size = 0;
        state.date = today.to_string();
        Ok(())
    }

    pub fn info(&self, event: &str, message: Option<&str>, fields: &[(&str, Value)]) {
        self.log(LogLevel::Info, event, message, fields);
    }

    #[allow(dead_code)] // Phase 2/3 log warnings for recoverable request failures.
    pub fn warn(&self, event: &str, message: Option<&str>, fields: &[(&str, Value)]) {
        self.log(LogLevel::Warn, event, message, fields);
    }

    pub fn error(&self, event: &str, message: Option<&str>, fields: &[(&str, Value)]) {
        self.log(LogLevel::Error, event, message, fields);
    }
}

static GLOBAL_LOGGER: OnceLock<AppLogger> = OnceLock::new();

pub fn init(data_dir: &Path) -> Result<&'static AppLogger, AppError> {
    if let Some(logger) = GLOBAL_LOGGER.get() {
        return Ok(logger);
    }
    let logger = AppLogger::new(data_dir)?;
    let _ = GLOBAL_LOGGER.set(logger);
    Ok(GLOBAL_LOGGER.get().expect("global logger"))
}

pub fn global() -> Option<&'static AppLogger> {
    GLOBAL_LOGGER.get()
}

#[allow(dead_code)] // Phase 2/3 log warnings for recoverable request failures.
pub fn warn(event: &str, message: Option<&str>, fields: &[(&str, Value)]) {
    if let Some(logger) = global() {
        logger.warn(event, message, fields);
    }
}

pub fn info(event: &str, message: Option<&str>, fields: &[(&str, Value)]) {
    if let Some(logger) = global() {
        logger.info(event, message, fields);
    }
}

pub fn error(event: &str, message: Option<&str>, fields: &[(&str, Value)]) {
    if let Some(logger) = global() {
        logger.error(event, message, fields);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn options(max_bytes: u64, max_files: usize) -> LoggerOptions {
        LoggerOptions {
            level: LogLevel::Info,
            max_bytes,
            max_files,
        }
    }

    #[test]
    fn writes_structured_private_logs() {
        let directory = tempfile::tempdir().expect("temp");
        let logger =
            AppLogger::with_options(directory.path(), options(1024 * 1024, 5)).expect("logger");

        logger.info(
            "test-event",
            Some("Test log entry"),
            &[("requestId", json!("local-test"))],
        );

        let log_path = paths::logs_dir(directory.path()).join("yappy.log");
        let output = fs::read_to_string(&log_path).expect("log content");
        assert!(output.contains("\"event\":\"test-event\""));
        assert!(output.contains("\"msg\":\"Test log entry\""));
        assert!(output.contains("\"requestId\":\"local-test\""));
        assert!(output.contains("\"level\":\"info\""));
        assert!(output.contains("\"timestamp\":"));

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let dir_mode = fs::metadata(paths::logs_dir(directory.path()))
                .expect("logs dir")
                .permissions()
                .mode()
                & 0o777;
            let file_mode = fs::metadata(&log_path)
                .expect("log file")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(dir_mode, 0o700);
            assert_eq!(file_mode, 0o600);
        }
    }

    #[test]
    fn rotates_by_size_and_keeps_five_files() {
        let directory = tempfile::tempdir().expect("temp");
        let logger = AppLogger::with_options(directory.path(), options(120, 5)).expect("logger");
        for index in 0..12 {
            logger.info(&format!("event-{index}"), Some("rotation entry"), &[]);
        }

        let logs = paths::logs_dir(directory.path());
        let names: Vec<String> = fs::read_dir(&logs)
            .expect("read logs")
            .map(|entry| {
                entry
                    .expect("entry")
                    .file_name()
                    .to_string_lossy()
                    .into_owned()
            })
            .collect();
        assert!(names.len() <= 5, "kept files: {names:?}");
        let current = fs::read_to_string(logs.join("yappy.log")).expect("current");
        assert!(current.contains("event-11"));
        assert!(!current.contains("event-0\""));
        let previous = fs::read_to_string(logs.join("yappy.log.1")).expect("previous");
        assert!(previous.contains("event-10"));

        let all: String = names
            .iter()
            .map(|name| fs::read_to_string(logs.join(name)).expect("read rotated"))
            .collect();
        assert!(!all.contains("event-0\""));
    }

    #[test]
    fn rotates_when_the_day_changes() {
        let directory = tempfile::tempdir().expect("temp");
        let day = Arc::new(AtomicUsize::new(1));
        let day_source = day.clone();
        let today: Arc<dyn Fn() -> String + Send + Sync> = Arc::new(move || {
            if day_source.load(Ordering::SeqCst) == 1 {
                "2026-12-19".to_string()
            } else {
                "2026-12-20".to_string()
            }
        });
        let logger = AppLogger::with_day_source(directory.path(), options(1024 * 1024, 5), today)
            .expect("logger");

        logger.info("day-one", Some("first day"), &[]);
        day.store(2, Ordering::SeqCst);
        logger.info("day-two", Some("second day"), &[]);

        let logs = paths::logs_dir(directory.path());
        let current = fs::read_to_string(logs.join("yappy.log")).expect("current");
        let previous = fs::read_to_string(logs.join("yappy.log.1")).expect("previous");
        assert!(current.contains("day-two"));
        assert!(!current.contains("day-one"));
        assert!(previous.contains("day-one"));
    }

    #[test]
    fn respects_the_log_level() {
        let directory = tempfile::tempdir().expect("temp");
        let logger = AppLogger::with_options(
            directory.path(),
            LoggerOptions {
                level: LogLevel::Warn,
                ..options(1024 * 1024, 5)
            },
        )
        .expect("logger");
        logger.info("hidden", None, &[]);
        logger.warn("shown", None, &[]);

        let output = fs::read_to_string(paths::logs_dir(directory.path()).join("yappy.log"))
            .expect("log content");
        assert!(!output.contains("hidden"));
        assert!(output.contains("shown"));
        assert_eq!(LogLevel::parse("DEBUG"), Some(LogLevel::Debug));
        assert_eq!(LogLevel::parse("bogus"), None);
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlinked_log_directory() {
        let directory = tempfile::tempdir().expect("temp");
        let outside = tempfile::tempdir().expect("outside");
        std::os::unix::fs::symlink(outside.path(), paths::logs_dir(directory.path()))
            .expect("symlink");
        let error = AppLogger::with_options(directory.path(), options(1024, 5))
            .err()
            .expect("symlink should fail");
        assert_eq!(
            error.detail_message(),
            "Yappy log directory cannot be a symbolic link."
        );
    }
}
