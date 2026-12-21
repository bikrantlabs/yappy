use std::ffi::OsString;
use std::fs;
use std::path::{Component, Path, PathBuf};

use crate::error::AppError;

pub fn data_dir() -> PathBuf {
    resolve_data_dir(
        std::env::var_os("YAPPY_DATA_DIR"),
        resolve_home_dir(std::env::var_os("USERPROFILE"), std::env::var_os("HOME")),
    )
}

pub fn resolve_home_dir(userprofile: Option<OsString>, home: Option<OsString>) -> Option<OsString> {
    let non_empty = |value: Option<OsString>| value.filter(|value| !value.is_empty());
    #[cfg(windows)]
    {
        non_empty(userprofile).or_else(|| non_empty(home))
    }
    #[cfg(not(windows))]
    {
        let _ = userprofile;
        non_empty(home)
    }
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

pub fn voices_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("voices")
}

pub fn outputs_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("outputs")
}

pub fn previews_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("previews")
}

pub fn logs_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("logs")
}

pub fn models_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("models")
}

pub fn model_archive_path(data_dir: &Path) -> PathBuf {
    data_dir.join("models.zip.part")
}

pub fn legacy_hub_dir() -> Option<PathBuf> {
    legacy_hub_dir_from(
        std::env::var_os("HF_HUB_CACHE"),
        std::env::var_os("HUGGINGFACE_HUB_CACHE"),
        std::env::var_os("XDG_CACHE_HOME"),
        resolve_home_dir(std::env::var_os("USERPROFILE"), std::env::var_os("HOME")),
    )
}

pub fn legacy_hub_dir_from(
    hf_hub_cache: Option<OsString>,
    huggingface_hub_cache: Option<OsString>,
    xdg_cache_home: Option<OsString>,
    home: Option<OsString>,
) -> Option<PathBuf> {
    for value in [hf_hub_cache, huggingface_hub_cache] {
        if let Some(value) = value
            && !value.is_empty()
        {
            return Some(PathBuf::from(value));
        }
    }
    if let Some(value) = xdg_cache_home
        && !value.is_empty()
    {
        return Some(PathBuf::from(value).join("huggingface").join("hub"));
    }
    let home = home?;
    if home.is_empty() {
        return None;
    }
    Some(
        PathBuf::from(home)
            .join(".cache")
            .join("huggingface")
            .join("hub"),
    )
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

pub fn ensure_storage_dir(data_dir: &Path, directory: &Path) -> Result<(), AppError> {
    ensure_private_dir(data_dir, "Yappy data directory cannot be a symbolic link.")?;
    ensure_private_dir(
        directory,
        "Yappy storage directories cannot be symbolic links.",
    )?;
    Ok(())
}

pub fn normalize_path(path: &Path) -> PathBuf {
    let mut normalized = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                if !normalized.pop() {
                    normalized.push("..");
                }
            }
            other => normalized.push(other.as_os_str()),
        }
    }
    normalized
}

pub fn is_within_dir(root: &Path, path: &Path) -> bool {
    let root = normalize_path(root);
    let path = normalize_path(path);
    path != root && path.starts_with(&root)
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

    #[cfg(windows)]
    #[test]
    fn prefers_userprofile_for_home_on_windows() {
        let profile = OsString::from(r"C:\Users\tester");
        let home = OsString::from(r"C:\legacy");
        assert_eq!(
            resolve_home_dir(Some(profile.clone()), Some(home.clone())),
            Some(profile)
        );
        assert_eq!(
            resolve_home_dir(None, Some(home.clone())),
            Some(home.clone())
        );
        assert_eq!(
            resolve_home_dir(Some(OsString::from("")), Some(home.clone())),
            Some(home)
        );
        assert_eq!(resolve_home_dir(None, None), None);
    }

    #[cfg(not(windows))]
    #[test]
    fn uses_home_on_unix() {
        assert_eq!(
            resolve_home_dir(
                Some(OsString::from(r"C:\ignored")),
                Some(OsString::from("/Users/tester"))
            ),
            Some(OsString::from("/Users/tester"))
        );
        assert_eq!(
            resolve_home_dir(None, Some(OsString::from("/Users/tester"))),
            Some(OsString::from("/Users/tester"))
        );
        assert_eq!(resolve_home_dir(None, None), None);
    }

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
        assert_eq!(models_dir(root), root.join("models"));
        assert_eq!(model_archive_path(root), root.join("models.zip.part"));
    }

    #[test]
    fn resolves_legacy_hugging_face_hub_cache() {
        assert_eq!(
            legacy_hub_dir_from(
                Some(OsString::from("/tmp/custom-hub")),
                Some(OsString::from("/tmp/ignored")),
                None,
                Some(OsString::from("/Users/tester")),
            ),
            Some(PathBuf::from("/tmp/custom-hub"))
        );
        assert_eq!(
            legacy_hub_dir_from(
                None,
                Some(OsString::from("/tmp/legacy-hub")),
                Some(OsString::from("/tmp/xdg")),
                Some(OsString::from("/Users/tester")),
            ),
            Some(PathBuf::from("/tmp/legacy-hub"))
        );
        assert_eq!(
            legacy_hub_dir_from(
                None,
                None,
                Some(OsString::from("/tmp/xdg")),
                Some(OsString::from("/Users/tester")),
            ),
            Some(PathBuf::from("/tmp/xdg/huggingface/hub"))
        );
        assert_eq!(
            legacy_hub_dir_from(None, None, None, Some(OsString::from("/Users/tester"))),
            Some(PathBuf::from("/Users/tester/.cache/huggingface/hub"))
        );
        assert_eq!(legacy_hub_dir_from(None, None, None, None), None);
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

    #[test]
    fn normalizes_paths_and_rejects_traversal_outside_root() {
        let root = Path::new("/tmp/yappy-data/outputs");
        assert!(is_within_dir(root, &root.join("render.wav")));
        assert!(!is_within_dir(root, &root.join("../secrets.wav")));
        assert!(!is_within_dir(root, &root.join("nested/../../secrets.wav")));
        assert!(!is_within_dir(root, root));
        assert!(!is_within_dir(
            root,
            Path::new("/tmp/yappy-data/outputs-evil/render.wav")
        ));
    }

    #[test]
    fn creates_private_storage_directory_and_refuses_symlinks() {
        let data = tempfile::tempdir().expect("data");
        let outputs = outputs_dir(data.path());
        ensure_storage_dir(data.path(), &outputs).expect("outputs");
        assert!(outputs.is_dir());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                fs::metadata(&outputs)
                    .expect("metadata")
                    .permissions()
                    .mode()
                    & 0o777,
                0o700
            );
        }

        #[cfg(unix)]
        {
            let outside = tempfile::tempdir().expect("outside");
            let linked = data.path().join("linked-outputs");
            std::os::unix::fs::symlink(outside.path(), &linked).expect("symlink");
            let error = ensure_storage_dir(data.path(), &linked).expect_err("symlink");
            assert_eq!(
                error.detail_message(),
                "Yappy storage directories cannot be symbolic links."
            );
        }
    }
}
