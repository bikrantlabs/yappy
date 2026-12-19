use std::path::PathBuf;

pub fn data_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os("YAPPY_DATA_DIR") {
        if !dir.is_empty() {
            return PathBuf::from(dir);
        }
    }

    let home = std::env::var_os("HOME").unwrap_or_default();
    PathBuf::from(home).join(".yappy")
}
