//! Lokasi skrip pendamping (services/ dan remotion/).

use std::{path::PathBuf, sync::OnceLock};

use tauri::{AppHandle, Manager};

static ROOT: OnceLock<PathBuf> = OnceLock::new();

/// Build pengembangan memakai folder project; aplikasi terpasang memakai
/// folder runtime/ yang ikut dipasang (lihat scripts/siapkan-runtime.mjs).
pub fn init(app: &AppHandle) -> Result<(), String> {
    let root = if cfg!(debug_assertions) {
        let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        manifest.parent().map(PathBuf::from).unwrap_or(manifest)
    } else {
        let dir = app.path().resource_dir().map_err(|e| e.to_string())?.join("runtime");
        // Node tidak bisa menjalankan skrip dari path berawalan \\?\.
        let text = dir.to_string_lossy();
        PathBuf::from(text.strip_prefix(r"\\?\").unwrap_or(&text))
    };
    let _ = ROOT.set(root);
    Ok(())
}

pub fn root() -> PathBuf {
    ROOT.get().cloned().unwrap_or_default()
}
