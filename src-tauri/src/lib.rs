mod commands;
mod db;
mod error;
mod logger;
mod paths;
mod presets;
mod runner;
mod service;
mod validation;

use serde_json::json;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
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
            let resource_dir = app.path().resource_dir().ok();
            let cli_path = runner::resolve_runtime_cli_path(resource_dir.as_deref());
            app.manage(commands::TtsRuntime::new(data_dir, cli_path));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_voices,
            commands::list_generations,
            commands::add_voice,
            commands::delete_voice,
            commands::preview_voice,
            commands::generate,
            commands::delete_generation,
            commands::probe_voice_file,
            commands::pick_voice_file,
            commands::spike_log,
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
