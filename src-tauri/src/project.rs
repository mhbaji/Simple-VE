use std::{fs, path::{Path, PathBuf}};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager};

use crate::settings::{self, write_atomic};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    dir: String,
    name: String,
    ratio: String,
    updated_at: u64,
    duration: f64,
    thumb: Option<String>,
    missing: usize,
}

#[derive(Serialize, Deserialize)]
pub struct Session {
    dir: String,
    name: String,
}

fn read_project(dir: &Path) -> Result<Value, String> {
    let file = dir.join("project.json");
    let text = fs::read_to_string(&file)
        .map_err(|e| format!("Tidak bisa membaca {}: {e}", file.display()))?;
    let project: Value = serde_json::from_str(&text)
        .map_err(|e| format!("Project rusak ({}): {e}", file.display()))?;
    if project["version"] != 1 || !project["doc"]["tracks"].is_array() {
        return Err(format!("Bukan project Simple VE: {}", file.display()));
    }
    Ok(project)
}

fn allow(app: &AppHandle, path: &str) -> bool {
    Path::new(path).is_file() && app.asset_protocol_scope().allow_file(path).is_ok()
}

fn summarize(app: &AppHandle, dir: &Path, project: &Value) -> ProjectSummary {
    let media = project["doc"]["media"].as_array().cloned().unwrap_or_default();
    let duration = project["doc"]["tracks"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|t| t["clips"].as_array().into_iter().flatten())
        .map(|c| c["start"].as_f64().unwrap_or(0.0) + c["duration"].as_f64().unwrap_or(0.0))
        .fold(0.0, f64::max);
    let thumb = media
        .iter()
        .filter_map(|m| {
            let id = m["id"].as_str()?;
            let key = match m["rev"].as_u64() {
                Some(rev) => format!("{id}-{rev}"),
                None => id.to_string(),
            };
            project["cache"][key.as_str()]["thumb"].as_str()
        })
        .find(|p| allow(app, p))
        .map(String::from);
    ProjectSummary {
        dir: dir.to_string_lossy().into_owned(),
        name: project["name"].as_str().unwrap_or("Tanpa nama").into(),
        ratio: project["ratio"].as_str().unwrap_or("9:16").into(),
        updated_at: project["updatedAt"].as_u64().unwrap_or(0),
        duration,
        thumb,
        missing: media
            .iter()
            .filter(|m| !m["path"].as_str().is_some_and(|p| Path::new(p).is_file()))
            .count(),
    }
}

#[tauri::command]
pub fn list_projects(app: AppHandle) -> Result<Vec<ProjectSummary>, String> {
    let root = PathBuf::from(settings::load(&app)?.projects_dir);
    let mut list: Vec<ProjectSummary> = match fs::read_dir(&root) {
        Ok(entries) => entries
            .flatten()
            .filter_map(|e| read_project(&e.path()).ok().map(|p| summarize(&app, &e.path(), &p)))
            .collect(),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(e) => return Err(format!("Folder project tidak bisa dibaca: {e}")),
    };
    list.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(list)
}

#[tauri::command]
pub fn load_project(dir: String) -> Result<Value, String> {
    read_project(Path::new(&dir))
}

#[tauri::command]
pub fn save_project(dir: String, project: Value) -> Result<(), String> {
    let text = serde_json::to_string_pretty(&project).map_err(|e| e.to_string())?;
    write_atomic(&Path::new(&dir).join("project.json"), &text)
}

fn session_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(settings::config_dir(app)?.join("session.json"))
}

/// Penanda project yang sedang terbuka. Jika masih ada saat aplikasi dibuka,
/// berarti aplikasi sebelumnya tidak ditutup dengan wajar.
#[tauri::command]
pub fn set_session(app: AppHandle, session: Option<Session>) -> Result<(), String> {
    let file = session_file(&app)?;
    match session {
        Some(s) => write_atomic(&file, &serde_json::to_string(&s).map_err(|e| e.to_string())?),
        None => match fs::remove_file(&file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        },
    }
}

#[tauri::command]
pub fn get_session(app: AppHandle) -> Result<Option<Session>, String> {
    Ok(fs::read_to_string(session_file(&app)?)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok()))
}

/// Izinkan tampilan membaca file yang dipakai project; kembalikan yang tidak ditemukan.
#[tauri::command]
pub fn allow_files(app: AppHandle, paths: Vec<String>) -> Vec<String> {
    paths.into_iter().filter(|p| !allow(&app, p)).collect()
}
