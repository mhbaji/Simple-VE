//! Efek suara (services/sfx) dan library audio global: `<library>/audio/<id>/`.

use std::{
    fs,
    path::{Path, PathBuf},
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::AppHandle;

use crate::{assets::stamp, settings::write_atomic, voice::service};

#[derive(Serialize, Deserialize, Clone)]
pub struct Sound {
    id: String,
    name: String,
    /// "musik" atau "efek".
    kind: String,
    /// Nama file di folder suara; saat dibaca menjadi path penuh.
    file: String,
    duration: f64,
    /// Deskripsi asal efek buatan.
    #[serde(default)]
    prompt: String,
}

fn sound_dir(library: &str, id: &str) -> Result<PathBuf, String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("Id audio tidak sah".into());
    }
    Ok(Path::new(library).join("audio").join(id))
}

fn read(dir: &Path) -> Option<Sound> {
    serde_json::from_str(&fs::read_to_string(dir.join("audio.json")).ok()?).ok()
}

fn write(dir: &Path, sound: &Sound) -> Result<(), String> {
    write_atomic(&dir.join("audio.json"), &serde_json::to_string_pretty(sound).map_err(|e| e.to_string())?)
}

#[tauri::command]
pub fn list_sounds(library_dir: String) -> Vec<Sound> {
    let Ok(entries) = fs::read_dir(Path::new(&library_dir).join("audio")) else { return Vec::new() };
    let mut out: Vec<Sound> = entries
        .flatten()
        .filter_map(|e| {
            let mut sound = read(&e.path())?;
            sound.file = e.path().join(&sound.file).to_string_lossy().into_owned();
            Some(sound)
        })
        .collect();
    out.sort_by(|a, b| b.id.cmp(&a.id));
    out
}

/// Salin file ke library. Nama file mengikuti nama suara supaya terbaca di daftar media.
#[tauri::command]
pub fn add_sound(
    library_dir: String,
    source: String,
    name: String,
    kind: String,
    duration: f64,
    prompt: String,
) -> Result<(), String> {
    let id = format!("s{}", stamp());
    let dir = sound_dir(&library_dir, &id)?;
    let stem: String = name.chars().map(|c| if c.is_alphanumeric() || " -_".contains(c) { c } else { '-' }).take(40).collect();
    let ext = Path::new(&source).extension().unwrap_or_default().to_string_lossy().to_lowercase();
    let file = format!("{}.{ext}", if stem.trim().is_empty() { "audio" } else { stem.trim() });
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let saved = fs::copy(&source, dir.join(&file))
        .map_err(|e| e.to_string())
        .and_then(|_| write(&dir, &Sound { id, name, kind, file, duration, prompt }));
    if saved.is_err() {
        let _ = fs::remove_dir_all(&dir);
    }
    saved
}

#[tauri::command]
pub fn rename_sound(library_dir: String, id: String, name: String) -> Result<(), String> {
    let dir = sound_dir(&library_dir, &id)?;
    let mut sound = read(&dir).ok_or("Audio tidak ditemukan")?;
    sound.name = name;
    write(&dir, &sound)
}

#[tauri::command]
pub fn delete_sound(library_dir: String, id: String) -> Result<(), String> {
    fs::remove_dir_all(sound_dir(&library_dir, &id)?).map_err(|e| e.to_string())
}

/// Buat beberapa variasi. Hasilnya draf: hanya yang disimpan masuk library.
#[tauri::command]
pub async fn generate_sfx(
    app: AppHandle,
    library_dir: String,
    model_dir: String,
    prompt: String,
    seconds: f64,
) -> Result<Value, String> {
    if prompt.trim().is_empty() {
        return Err("Deskripsi suara masih kosong".into());
    }
    let drafts = Path::new(&library_dir).join("efek-draf");
    let out = drafts.join(stamp().to_string());
    let job = json!({
        "prompt": prompt.trim(), "seconds": seconds.clamp(1.0, 30.0), "count": 2,
        "outDir": out, "modelDir": model_dir,
    });
    let result = service(app, "sfx/generate.py", job).await;
    // Draf lama dibuang; yang disimpan sudah punya salinan sendiri.
    if result.is_ok() {
        for old in fs::read_dir(&drafts).into_iter().flatten().flatten() {
            if old.path() != out {
                let _ = fs::remove_dir_all(old.path());
            }
        }
    } else {
        let _ = fs::remove_dir_all(&out);
    }
    result
}
