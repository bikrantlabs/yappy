mod audio;
mod cleanup;
mod commands;
mod db;
mod error;
mod logger;
mod models;
mod paths;
mod presets;
mod runner;
mod service;
mod validation;

use std::sync::Arc;

use serde_json::json;
use tauri::menu::{HELP_SUBMENU_ID, Menu, MenuItem, PredefinedMenuItem};
use tauri::{Emitter, Manager};

const GITHUB_URL: &str = "https://github.com/bikrantlabs/yappy";
const ISSUES_URL: &str = "https://github.com/bikrantlabs/yappy/issues";

fn build_menu(app: &tauri::AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::default(app)?;
    if let Some(item) = menu.get(HELP_SUBMENU_ID)
        && let Some(help) = item.as_submenu()
    {
        let github = MenuItem::with_id(app, "help-github", "Yappy on GitHub", true, None::<&str>)?;
        let issues = MenuItem::with_id(app, "help-issues", "Report an Issue", true, None::<&str>)?;
        let separator = PredefinedMenuItem::separator(app)?;
        let data_folder = MenuItem::with_id(
            app,
            "help-data-folder",
            "Show Data Folder",
            true,
            None::<&str>,
        )?;
        let logs = MenuItem::with_id(app, "help-logs", "Show Logs", true, None::<&str>)?;
        help.append_items(&[&github, &issues, &separator, &data_folder, &logs])?;
    }
    Ok(menu)
}

fn handle_menu_event(id: &str) {
    let result = match id {
        "help-github" => commands::open_target(GITHUB_URL),
        "help-issues" => commands::open_target(ISSUES_URL),
        "help-data-folder" => commands::open_target(&paths::data_dir().to_string_lossy()),
        "help-logs" => {
            commands::open_target(&paths::logs_dir(&paths::data_dir()).to_string_lossy())
        }
        _ => return,
    };
    if let Err(error) = result {
        logger::error(
            "menu_action_failed",
            Some(&error),
            &[("menuItem", json!(id))],
        );
    }
}

fn handle_external_url(url: &tauri::Url) -> bool {
    match url.scheme() {
        "http" | "https" | "mailto" => {
            if let Err(error) = commands::open_target(url.as_str()) {
                logger::error(
                    "external_link_failed",
                    Some(&error),
                    &[("url", json!(url.as_str()))],
                );
            }
            false
        }
        _ => false,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .menu(build_menu)
        .on_menu_event(|_app, event| handle_menu_event(event.id().as_ref()))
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
            let app_handle = app.handle().clone();
            let listener: models::StatusListener = Arc::new(move |status: &models::ModelStatus| {
                let _ = app_handle.emit(models::STATUS_EVENT, status.clone());
            });
            let model_manager =
                models::ModelManager::new(data_dir.clone(), cli_path.clone(), Some(listener));
            let model_status = model_manager.status();
            logger::info(
                "model_check",
                None,
                &[
                    ("state", json!(model_status.state)),
                    ("downloadedBytes", json!(model_status.downloaded_bytes)),
                    ("totalBytes", json!(model_status.total_bytes)),
                    ("cloningReady", json!(model_status.cloning_ready)),
                ],
            );
            app.manage(commands::TtsRuntime::new(data_dir, cli_path, model_manager));

            let window_config = app
                .config()
                .app
                .windows
                .first()
                .cloned()
                .ok_or_else(|| tauri::Error::WindowNotFound)?;
            tauri::WebviewWindowBuilder::from_config(app.handle(), &window_config)?
                .on_navigation(|url| match url.scheme() {
                    "tauri" | "asset" | "about" => true,
                    "http" | "https"
                        if url.host_str() == Some("tauri.localhost")
                            || (cfg!(dev) && url.host_str() == Some("localhost")) =>
                    {
                        true
                    }
                    _ => handle_external_url(url),
                })
                .on_new_window(|url, _features| {
                    handle_external_url(&url);
                    tauri::webview::NewWindowResponse::Deny
                })
                .on_permission_request(|_, kind| match kind {
                    tauri::webview::PermissionKind::Microphone => {
                        tauri::webview::PermissionResponse::Allow
                    }
                    _ => tauri::webview::PermissionResponse::Default,
                })
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_voices,
            commands::list_generations,
            commands::get_model_status,
            commands::prepare_model,
            commands::add_voice,
            commands::add_recorded_voice,
            commands::delete_voice,
            commands::preview_voice,
            commands::generate,
            commands::delete_generation,
            commands::save_generation,
            commands::copy_text,
            commands::pick_voice_file,
            commands::open_logs_folder,
            commands::log_frontend,
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
