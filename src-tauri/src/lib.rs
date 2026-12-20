mod commands;
mod db;
mod error;
mod logger;
mod paths;
mod presets;

use serde_json::json;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|_| {
            let data_dir = paths::data_dir();
            match logger::init(&data_dir) {
                Ok(_) => logger::info(
                    "app_started",
                    None,
                    &[("version", json!(env!("CARGO_PKG_VERSION")))],
                ),
                Err(error) => eprintln!(
                    "[yappy] could not initialize logging: {}",
                    error.detail_message()
                ),
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_voices,
            commands::list_generations,
            commands::probe_voice_file,
            commands::pick_voice_file,
            commands::spike_log,
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
