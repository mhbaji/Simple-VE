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
    if !matches!(project["version"].as_u64(), Some(1 | 2)) || !project["doc"]["tracks"].is_array() {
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

/// Sebelum project versi 1 ditimpa susunan baru, file lamanya disimpan.
fn backup_old(file: &Path, project: &Value) -> Result<(), String> {
    let backup = file.with_file_name("project.v1.bak.json");
    if project["version"] != 2 || backup.exists() {
        return Ok(());
    }
    let old = fs::read_to_string(file).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok());
    match old {
        Some(old) if old["version"] == 1 => fs::copy(file, backup)
            .map(|_| ())
            .map_err(|e| format!("Cadangan project lama gagal dibuat: {e}")),
        _ => Ok(()),
    }
}

#[tauri::command]
pub fn save_project(dir: String, project: Value) -> Result<(), String> {
    let text = serde_json::to_string_pretty(&project).map_err(|e| e.to_string())?;
    let file = Path::new(&dir).join("project.json");
    backup_old(&file, &project)?;
    write_atomic(&file, &text)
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

fn require_srt(path: &str) -> Result<&Path, String> {
    let file = Path::new(path);
    match file.extension() {
        Some(e) if e.eq_ignore_ascii_case("srt") => Ok(file),
        _ => Err("Hanya file .srt".into()),
    }
}

/// SRT lama sering bukan UTF-8; kenali UTF-16, sisanya dianggap Latin-1.
fn decode_text(bytes: Vec<u8>) -> String {
    if let [a @ (0xFF | 0xFE), 0xFF | 0xFE, rest @ ..] = bytes.as_slice() {
        let units: Vec<u16> = rest
            .chunks_exact(2)
            .map(|c| if *a == 0xFF { u16::from_le_bytes([c[0], c[1]]) } else { u16::from_be_bytes([c[0], c[1]]) })
            .collect();
        return String::from_utf16_lossy(&units);
    }
    String::from_utf8(bytes).unwrap_or_else(|e| e.into_bytes().iter().map(|&b| b as char).collect())
}

#[tauri::command]
pub fn read_srt(path: String) -> Result<String, String> {
    let file = require_srt(&path)?;
    let meta = fs::metadata(file).map_err(|e| format!("SRT tidak bisa dibuka: {e}"))?;
    if meta.len() > 5_000_000 {
        return Err("File SRT terlalu besar".into());
    }
    fs::read(file).map(decode_text).map_err(|e| format!("SRT tidak bisa dibaca: {e}"))
}

#[tauri::command]
pub fn write_srt(path: String, content: String) -> Result<(), String> {
    let file = require_srt(&path)?;
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(file, content).map_err(|e| format!("SRT tidak bisa disimpan: {e}"))
}

/// Izinkan tampilan membaca file yang dipakai project; kembalikan yang tidak ditemukan.
#[tauri::command]
pub fn allow_files(app: AppHandle, paths: Vec<String>) -> Vec<String> {
    paths.into_iter().filter(|p| !allow(&app, p)).collect()
}
