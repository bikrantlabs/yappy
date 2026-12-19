mod commands;
mod db;
mod paths;
mod presets;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::list_voices,
            commands::list_generations,
            commands::probe_voice_file,
            commands::spike_log,
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
