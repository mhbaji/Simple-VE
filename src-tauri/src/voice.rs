//! Voice over (services/tts), profil suara, rekaman, dan pembersih audio.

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
    media::{run, tool},
    stt::{run_job, SttState},
};

/// Sama dengan pembersih di Simple TS: buang dengung dan desis, lalu samakan kekerasan.
const CLEAN_FILTER: &str = "highpass=f=70,afftdn=nr=12:nf=-40:tn=1,loudnorm=I=-20:TP=-2:LRA=11";

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    id: String,
    name: String,
    reference_text: String,
    /// Diisi saat dibaca.
    #[serde(default)]
    reference: String,
}

fn stamp() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or_default()
}

/// Id folder profil; tolak karakter yang bisa keluar dari folder.
fn profile_dir(library: &str, id: &str) -> Result<PathBuf, String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("Id profil tidak sah".into());
    }
    Ok(Path::new(library).join("suara").join(id))
}

#[tauri::command]
pub fn list_voices(library_dir: String) -> Vec<Profile> {
    let Ok(entries) = fs::read_dir(Path::new(&library_dir).join("suara")) else { return Vec::new() };
    let mut out: Vec<Profile> = entries
        .flatten()
        .filter_map(|e| {
            let text = fs::read_to_string(e.path().join("profil.json")).ok()?;
            let mut profile: Profile = serde_json::from_str(&text).ok()?;
            profile.reference = e.path().join("acuan.wav").to_string_lossy().into_owned();
            Some(profile)
        })
        .collect();
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

#[tauri::command]
pub fn delete_voice(library_dir: String, id: String) -> Result<(), String> {
    fs::remove_dir_all(profile_dir(&library_dir, &id)?).map_err(|e| e.to_string())
}

/// Jalankan layanan di services/ dengan satu file pekerjaan; kembalikan isi `result`.
pub(crate) async fn service(app: AppHandle, script: &'static str, job: Value) -> Result<Value, String> {
    let state = app.state::<SttState>();
    if state.running.swap(true, Ordering::SeqCst) {
        return Err("Proses AI lain sedang berjalan.".into());
    }
    state.cancelled.store(false, Ordering::SeqCst);
    let worker = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let state = worker.state::<SttState>();
        let file = std::env::temp_dir().join(format!("simpleve-suara-{}.json", stamp()));
        fs::write(&file, job.to_string()).map_err(|e| e.to_string())?;
        let result = run_job(&state, script, &[file.as_os_str()], |p| {
            // "tts/voice.py" → "tts-progress"
            let _ = worker.emit(&format!("{}-progress", script.split('/').next().unwrap_or_default()), p);
        });
        let _ = fs::remove_file(&file);
        result
    })
    .await;
    state.running.store(false, Ordering::SeqCst);
    result.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn create_voice(
    app: AppHandle,
    library_dir: String,
    model_dir: String,
    source: String,
    name: String,
) -> Result<(), String> {
    let id = format!("s{}", stamp());
    let dir = profile_dir(&library_dir, &id)?;
    let job = json!({ "mode": "profile", "source": source, "outDir": dir, "modelDir": model_dir });
    let saved = service(app, "tts/voice.py", job).await.and_then(|result| {
        let profile = Profile {
            id: id.clone(),
            name,
            reference_text: result["referenceText"].as_str().unwrap_or_default().to_string(),
            reference: String::new(),
        };
        let text = serde_json::to_string_pretty(&profile).map_err(|e| e.to_string())?;
        fs::write(dir.join("profil.json"), text).map_err(|e| e.to_string())
    });
    if saved.is_err() {
        let _ = fs::remove_dir_all(&dir);
    }
    saved
}

#[tauri::command]
pub async fn speak(
    app: AppHandle,
    library_dir: String,
    model_dir: String,
    voice_id: String,
    texts: Vec<String>,
    speed: f64,
) -> Result<Value, String> {
    let profile = list_voices(library_dir.clone())
        .into_iter()
        .find(|p| p.id == voice_id)
        .ok_or("Profil suara tidak ditemukan")?;
    // Satu baris teks = satu klip, jadi baris baru di dalam bagian digabung.
    let texts: Vec<String> = texts.iter().map(|t| t.split_whitespace().collect::<Vec<_>>().join(" ")).collect();
    if texts.is_empty() || texts.iter().any(String::is_empty) {
        return Err("Naskah masih kosong".into());
    }
    let out = Path::new(&library_dir).join("voiceover").join(stamp().to_string());
    fs::create_dir_all(&out).map_err(|e| e.to_string())?;
    let job = json!({
        "mode": "speak", "texts": texts, "outDir": out, "modelDir": model_dir,
        "reference": profile.reference, "referenceText": profile.reference_text,
        "speed": speed.clamp(0.5, 1.5),
    });
    service(app, "tts/voice.py", job).await
}

/// Simpan rekaman mikrofon (WebM) sebagai WAV di library.
#[tauri::command]
pub async fn save_recording(library_dir: String, data: Vec<u8>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = Path::new(&library_dir).join("rekaman");
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let name = format!("rekaman-{}", stamp());
        let raw = dir.join(format!("{name}.webm"));
        let wav = dir.join(format!("{name}.wav"));
        fs::write(&raw, data).map_err(|e| e.to_string())?;
        let mut cmd = tool("ffmpeg");
        cmd.args(["-v", "error", "-y", "-i"]).arg(&raw).args(["-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le"]).arg(&wav);
        // Jika konversi gagal, file mentah tetap ada supaya rekaman tidak hilang.
        run(cmd)?;
        let _ = fs::remove_file(&raw);
        Ok(wav.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Codec audio yang cocok dengan wadah file.
fn audio_codec(ext: &str) -> (&'static str, &'static str) {
    match ext {
        "webm" | "ogg" => ("libopus", "webm"),
        "wav" => ("pcm_s16le", "wav"),
        "mp3" => ("libmp3lame", "mp3"),
        "flac" => ("flac", "flac"),
        "mov" => ("aac", "mov"),
        "mp4" => ("aac", "mp4"),
        _ => ("aac", "m4a"),
    }
}

/// Salinan file dengan audio yang sudah dibersihkan; gambarnya disalin apa adanya.
#[tauri::command]
pub async fn clean_audio(library_dir: String, path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let source = Path::new(&path);
        let ext = source.extension().unwrap_or_default().to_string_lossy().to_lowercase();
        let (codec, out_ext) = audio_codec(&ext);
        let dir = Path::new(&library_dir).join("bersih");
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let stem = source.file_stem().unwrap_or_default().to_string_lossy();
        let out = dir.join(format!("{stem} (bersih {}).{out_ext}", stamp() % 1_000_000));
        let mut cmd = tool("ffmpeg");
        cmd.args(["-v", "error", "-y", "-i"])
            .arg(source)
            .args(["-map", "0:v:0?", "-map", "0:a:0", "-c:v", "copy", "-af", CLEAN_FILTER, "-ar", "48000", "-c:a", codec]);
        if matches!(codec, "aac" | "libopus" | "libmp3lame") {
            cmd.args(["-b:a", "192k"]);
        }
        cmd.arg(&out);
        run(cmd).inspect_err(|_| {
            let _ = fs::remove_file(&out);
        })?;
        Ok(out.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}
