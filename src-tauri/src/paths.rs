use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};

use crate::error::AppError;

pub fn data_dir() -> PathBuf {
    resolve_data_dir(std::env::var_os("YAPPY_DATA_DIR"), std::env::var_os("HOME"))
}

pub fn resolve_data_dir(override_dir: Option<OsString>, home: Option<OsString>) -> PathBuf {
    if let Some(dir) = override_dir
        && !dir.is_empty()
    {
        return PathBuf::from(dir);
    }

    PathBuf::from(home.unwrap_or_default()).join(".yappy")
}

pub fn database_path(data_dir: &Path) -> PathBuf {
    data_dir.join("yappy.sqlite")
}

#[allow(dead_code)] // Phase 2 storage commands use these directories.
pub fn voices_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("voices")
}

#[allow(dead_code)]
pub fn outputs_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("outputs")
}

#[allow(dead_code)]
pub fn previews_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("previews")
}

pub fn logs_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("logs")
}

pub fn ensure_private_dir(path: &Path, symlink_message: &str) -> Result<(), AppError> {
    match fs::symlink_metadata(path) {
        Ok(metadata) => {
            if metadata.file_type().is_symlink() {
                return Err(AppError::internal(symlink_message));
            }
            if !metadata.is_dir() {
                return Err(AppError::internal(format!(
                    "{} is not a directory.",
                    path.display()
                )));
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            fs::create_dir_all(path).map_err(|error| {
                AppError::internal(format!("Could not create {}: {error}", path.display()))
            })?;
        }
        Err(error) => {
            return Err(AppError::internal(format!(
                "Could not inspect {}: {error}",
                path.display()
            )));
        }
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o700)).map_err(|error| {
            AppError::internal(format!("Could not secure {}: {error}", path.display()))
        })?;
    }

    Ok(())
}

pub fn reject_symlink(path: &Path, message: &str) -> Result<(), AppError> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_symlink() => {
            return Err(AppError::internal(message));
        }
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => {
            return Err(AppError::internal(format!(
                "Could not inspect {}: {error}",
                path.display()
            )));
        }
    }
    Ok(())
}

pub fn set_private_file_permissions(path: &Path) -> Result<(), AppError> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o600)).map_err(|error| {
            AppError::internal(format!("Could not secure {}: {error}", path.display()))
        })?;
    }
    #[cfg(not(unix))]
    let _ = path;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_default_and_override_data_dir() {
        assert_eq!(
            resolve_data_dir(None, Some(OsString::from("/Users/tester"))),
            PathBuf::from("/Users/tester/.yappy")
        );
        assert_eq!(
            resolve_data_dir(
                Some(OsString::from("")),
                Some(OsString::from("/Users/tester"))
            ),
            PathBuf::from("/Users/tester/.yappy")
        );
        assert_eq!(
            resolve_data_dir(
                Some(OsString::from("/tmp/yappy-data")),
                Some(OsString::from("/Users/tester"))
            ),
            PathBuf::from("/tmp/yappy-data")
        );
    }

    #[test]
    fn exposes_shared_data_layout() {
        let root = Path::new("/tmp/yappy-root");
        assert_eq!(database_path(root), root.join("yappy.sqlite"));
        assert_eq!(voices_dir(root), root.join("voices"));
        assert_eq!(outputs_dir(root), root.join("outputs"));
        assert_eq!(previews_dir(root), root.join("previews"));
        assert_eq!(logs_dir(root), root.join("logs"));
    }

    #[test]
    fn creates_private_directory() {
        let directory = tempfile::tempdir().expect("temp");
        let nested = directory.path().join("data").join("logs");
        ensure_private_dir(&nested, "Yappy data directory cannot be a symbolic link.")
            .expect("ensure directory");
        assert!(nested.is_dir());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&nested)
                .expect("metadata")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o700);
        }
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlinked_directory() {
        let directory = tempfile::tempdir().expect("temp");
        let target = directory.path().join("real");
        fs::create_dir(&target).expect("target");
        let link = directory.path().join("linked");
        std::os::unix::fs::symlink(&target, &link).expect("symlink");

        let error = ensure_private_dir(&link, "Yappy data directory cannot be a symbolic link.")
            .expect_err("symlink should be refused");
        assert_eq!(
            error.detail_message(),
            "Yappy data directory cannot be a symbolic link."
        );
    }

    #[cfg(unix)]
    #[test]
    fn detects_dangling_file_symlink() {
        let directory = tempfile::tempdir().expect("temp");
        let target = directory.path().join("outside.sqlite");
        let link = directory.path().join("yappy.sqlite");
        std::os::unix::fs::symlink(&target, &link).expect("symlink");

        let error = reject_symlink(&link, "Yappy database files cannot be symbolic links.")
            .expect_err("symlink should be refused");
        assert_eq!(
            error.detail_message(),
            "Yappy database files cannot be symbolic links."
        );
        assert!(!target.exists());
    }
}
