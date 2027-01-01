use std::{fs, path::{Path, PathBuf}};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub projects_dir: String,
    pub library_dir: String,
    pub models_dir: String,
    pub use_proxy: bool,
    pub default_ratio: String,
    pub grid_size: u32,
    pub output_dir: String,
    /// Asisten AI di PC ini boleh mengendalikan aplikasi.
    pub mcp_enabled: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            projects_dir: String::new(),
            library_dir: String::new(),
            models_dir: String::new(),
            use_proxy: true,
            default_ratio: "9:16".into(),
            grid_size: 8,
            output_dir: String::new(),
            mcp_enabled: false,
        }
    }
}

/// Folder data khusus untuk pengujian, hanya berlaku di build debug.
fn test_dir() -> Option<PathBuf> {
    if !cfg!(debug_assertions) {
        return None;
    }
    std::env::var_os("SIMPLEVE_DATA_DIR").map(PathBuf::from)
}

pub fn config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    match test_dir() {
        Some(dir) => Ok(dir.join("config")),
        None => app.path().app_config_dir().map_err(|e| e.to_string()),
    }
}

pub fn load(app: &AppHandle) -> Result<Settings, String> {
    let file = config_dir(app)?.join("settings.json");
    let mut settings: Settings = match fs::read_to_string(&file) {
        Ok(text) => serde_json::from_str(&text)
            .map_err(|e| format!("Pengaturan rusak ({}): {e}", file.display()))?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Settings::default(),
        Err(e) => return Err(e.to_string()),
    };
    let base = match test_dir() {
        Some(dir) => dir,
        None => app.path().document_dir().map_err(|e| e.to_string())?.join("SimpleVE"),
    };
    let fill = |value: &mut String, name: &str| {
        if value.is_empty() {
            *value = base.join(name).to_string_lossy().into_owned();
        }
    };
    fill(&mut settings.projects_dir, "projects");
    fill(&mut settings.library_dir, "library");
    fill(&mut settings.models_dir, "models");
    fill(&mut settings.output_dir, "hasil");
    Ok(settings)
}

/// Tulis ke file sementara lalu ganti nama, supaya file lama tidak rusak jika aplikasi mati.
pub fn write_atomic(file: &Path, text: &str) -> Result<(), String> {
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = file.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, file).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_settings(app: AppHandle) -> Result<Settings, String> {
    load(&app)
}

#[tauri::command]
pub fn save_settings(app: AppHandle, settings: Settings) -> Result<(), String> {
    let text = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    write_atomic(&config_dir(&app)?.join("settings.json"), &text)
}
