//! Library aset global: `<library>/aset/<id>/` berisi aset.json, video, dan poster.

use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::Ordering,
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::{
    media::tool,
    settings::write_atomic,
    stt::{run_script, SttState},
};

#[derive(Serialize, Deserialize, Clone)]
pub struct Asset {
    id: String,
    name: String,
    template: String,
    /// Parameter template, supaya bisa diedit dan dirender ulang.
    params: Value,
    /// Nama file di folder aset; saat dibaca menjadi path penuh.
    file: String,
    poster: String,
    duration: f64,
}

pub(crate) fn stamp() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or_default()
}

fn asset_dir(library: &str, id: &str) -> Result<PathBuf, String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("Id aset tidak sah".into());
    }
    Ok(Path::new(library).join("aset").join(id))
}

fn read(dir: &Path) -> Option<Asset> {
    serde_json::from_str(&fs::read_to_string(dir.join("aset.json")).ok()?).ok()
}

fn write(dir: &Path, asset: &Asset) -> Result<(), String> {
    write_atomic(&dir.join("aset.json"), &serde_json::to_string_pretty(asset).map_err(|e| e.to_string())?)
}

/// Path penuh untuk tampilan.
fn full(dir: &Path, mut asset: Asset) -> Asset {
    asset.file = dir.join(&asset.file).to_string_lossy().into_owned();
    asset.poster = dir.join(&asset.poster).to_string_lossy().into_owned();
    asset
}

#[tauri::command]
pub fn list_assets(library_dir: String) -> Vec<Asset> {
    let Ok(entries) = fs::read_dir(Path::new(&library_dir).join("aset")) else { return Vec::new() };
    let mut out: Vec<Asset> = entries.flatten().filter_map(|e| Some(full(&e.path(), read(&e.path())?))).collect();
    // yang terbaru dulu (id berisi waktu pembuatan)
    out.sort_by(|a, b| b.id.cmp(&a.id));
    out
}

#[tauri::command]
pub fn rename_asset(library_dir: String, id: String, name: String) -> Result<(), String> {
    let dir = asset_dir(&library_dir, &id)?;
    let mut asset = read(&dir).ok_or("Aset tidak ditemukan")?;
    asset.name = name;
    write(&dir, &asset)
}

#[tauri::command]
pub fn delete_asset(library_dir: String, id: String) -> Result<(), String> {
    fs::remove_dir_all(asset_dir(&library_dir, &id)?).map_err(|e| e.to_string())
}

/// Render template lalu simpan. Render ulang membuat file baru: file lama
/// dibiarkan karena project lain mungkin masih memakainya.
#[tauri::command]
pub async fn render_asset(
    app: AppHandle,
    library_dir: String,
    id: Option<String>,
    name: String,
    template: String,
    params: Value,
    alpha: bool,
) -> Result<Asset, String> {
    let state = app.state::<SttState>();
    if state.running.swap(true, Ordering::SeqCst) {
        return Err("Proses berat lain sedang berjalan.".into());
    }
    state.cancelled.store(false, Ordering::SeqCst);
    let worker = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let state = worker.state::<SttState>();
        let is_new = id.is_none();
        let id = id.unwrap_or_else(|| format!("a{}", stamp()));
        let dir = asset_dir(&library_dir, &id)?;
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let version = stamp();
        // Nama file ini yang tampil di daftar media project.
        let stem: String = name.chars().map(|c| if c.is_alphanumeric() || " -_".contains(c) { c } else { '-' }).take(40).collect();
        let file = format!("{} {}.{}", stem.trim(), version % 1_000_000, if alpha { "webm" } else { "mp4" });
        let poster = format!("poster-{version}.png");
        let job = json!({
            "template": template, "props": params, "alpha": alpha,
            "output": dir.join(&file), "poster": dir.join(&poster),
        });
        let job_file = std::env::temp_dir().join(format!("simpleve-aset-{version}.json"));
        fs::write(&job_file, job.to_string()).map_err(|e| e.to_string())?;
        let mut cmd = tool("node");
        // Remotion mencari Chrome Headless Shell dari folder kerja.
        let root = crate::paths::root();
        cmd.current_dir(&root).arg(root.join("remotion").join("render.mjs")).arg(&job_file);
        let rendered = run_script(&state, cmd, |p| {
            let _ = worker.emit("asset-progress", p);
        });
        let _ = fs::remove_file(&job_file);
        let saved = rendered.and_then(|out| {
            let old = read(&dir);
            let asset = Asset {
                id: id.clone(), name, template, params, file, poster,
                duration: out["duration"].as_f64().unwrap_or_default(),
            };
            write(&dir, &asset)?;
            // Poster lama tidak dipakai project mana pun.
            if let Some(old) = old {
                let _ = fs::remove_file(dir.join(old.poster));
            }
            Ok(full(&dir, asset))
        });
        if saved.is_err() && is_new {
            let _ = fs::remove_dir_all(&dir);
        }
        saved
    })
    .await;
    state.running.store(false, Ordering::SeqCst);
    result.map_err(|e| e.to_string())?
}
