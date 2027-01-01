//! Auto caption: campur suara timeline jadi WAV, lalu jalankan services/stt.

use std::{
    fs,
    io::{BufRead, BufReader, Read},
    path::{Path, PathBuf},
    process::{Child, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::{
    export::{audio_chain, AudioPiece},
    media::tool,
};

#[derive(Default)]
pub struct SttState {
    pub(crate) running: AtomicBool,
    pub(crate) cancelled: AtomicBool,
    child: Mutex<Option<Child>>,
}

#[derive(Serialize, Deserialize)]
pub struct Word {
    text: String,
    start: f64,
    end: f64,
}

const CANCELLED: &str = "Dibatalkan";

/// Jalankan proses yang bisa dibatalkan; `line` dipanggil untuk tiap baris stdout.
fn run(state: &SttState, mut cmd: std::process::Command, mut line: impl FnMut(&str)) -> Result<(), String> {
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let name = cmd.get_program().to_string_lossy().into_owned();
    let mut child = cmd.spawn().map_err(|e| format!("{name} tidak bisa dijalankan: {e}"))?;
    let stdout = child.stdout.take().unwrap();
    let mut stderr = child.stderr.take().unwrap();
    *state.child.lock().unwrap() = Some(child);
    // Batal bisa datang tepat sebelum proses tersimpan.
    if state.cancelled.load(Ordering::SeqCst) {
        if let Some(child) = state.child.lock().unwrap().as_mut() {
            kill_tree(child);
        }
    }
    let errors = std::thread::spawn(move || {
        let mut text = Vec::new();
        let _ = stderr.read_to_end(&mut text);
        String::from_utf8_lossy(&text).into_owned()
    });
    BufReader::new(stdout).lines().map_while(Result::ok).for_each(|l| line(&l));
    let status = match state.child.lock().unwrap().take() {
        Some(mut child) => child.wait().map_err(|e| e.to_string())?,
        None => return Err(CANCELLED.into()),
    };
    let errors = errors.join().unwrap_or_default();
    if state.cancelled.load(Ordering::SeqCst) {
        return Err(CANCELLED.into());
    }
    if !status.success() {
        let last = errors.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("tanpa keterangan");
        return Err(format!("{name} gagal: {last}"));
    }
    Ok(())
}

fn mix(state: &SttState, pieces: &[AudioPiece], samples: u64, work: &Path) -> Result<PathBuf, String> {
    let mut cmd = tool("ffmpeg");
    cmd.args(["-v", "error", "-y"]);
    let mut graph = String::new();
    let mut inputs = String::new();
    for (i, a) in pieces.iter().enumerate() {
        let (from, length, path) = a.source();
        cmd.args(["-ss", &format!("{from:.6}"), "-t", &format!("{length:.6}"), "-i"]).arg(path);
        graph += &format!("[{i}:a:0]{},adelay={}S:all=1[a{i}];", audio_chain(&a.piece, a.samples), a.delay);
        inputs += &format!("[a{i}]");
    }
    graph += &format!(
        "{inputs}amix=inputs={}:normalize=0:duration=longest,apad,atrim=end_sample={samples},aresample=16000[a]",
        pieces.len()
    );
    fs::write(work.join("filter.txt"), graph).map_err(|e| e.to_string())?;
    let wav = work.join("suara.wav");
    cmd.arg("-/filter_complex")
        .arg(work.join("filter.txt"))
        .args(["-map", "[a]", "-ac", "1", "-c:a", "pcm_s16le"])
        .arg(&wav);
    run(state, cmd, |_| {})?;
    Ok(wav)
}

/// Jalankan skrip di services/ yang membalas baris JSON: progress, result, atau error.
pub(crate) fn run_job(
    state: &SttState,
    script: &str,
    args: &[&std::ffi::OsStr],
    progress: impl Fn(f64),
) -> Result<Value, String> {
    // Di build pengembangan layanan ada di sebelah folder src-tauri.
    let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("../services").join(script);
    let mut cmd = tool("python");
    cmd.env("PYTHONDONTWRITEBYTECODE", "1").arg("-u").arg(script).args(args);
    run_script(state, cmd, progress)
}

/// Baca balasan skrip (Python atau Node).
pub(crate) fn run_script(state: &SttState, cmd: std::process::Command, progress: impl Fn(f64)) -> Result<Value, String> {
    let mut answer = None;
    let mut error = None;
    let result = run(state, cmd, |line| {
        let Ok(mut message) = serde_json::from_str::<Value>(line) else { return };
        if let Some(p) = message["progress"].as_f64() {
            progress(p);
        } else if let Some(text) = message["error"].as_str() {
            error = Some(text.to_string());
        } else if !message["result"].is_null() {
            answer = Some(message["result"].take());
        }
    });
    // Pesan dari layanan lebih jelas daripada kode keluar proses.
    match (error, result) {
        (Some(text), _) => Err(text),
        (None, Err(e)) => Err(e),
        (None, Ok(())) => answer.ok_or_else(|| "Layanan AI tidak memberi hasil".into()),
    }
}

fn recognize(
    state: &SttState,
    wav: &Path,
    model_dir: &str,
    progress: impl Fn(f64),
) -> Result<Vec<Word>, String> {
    let args = [wav.as_os_str(), "--model-dir".as_ref(), model_dir.as_ref()];
    let result = run_job(state, "stt/transcribe.py", &args, progress)?;
    serde_json::from_value(result).map_err(|e| e.to_string())
}

/// `pieces`: suara timeline yang berisi ucapan; waktu kata yang dikembalikan = waktu timeline.
#[tauri::command]
pub async fn transcribe(
    app: AppHandle,
    pieces: Vec<AudioPiece>,
    samples: u64,
    model_dir: String,
) -> Result<Vec<Word>, String> {
    if pieces.is_empty() {
        return Err("Tidak ada suara di timeline untuk dijadikan caption.".into());
    }
    let state = app.state::<SttState>();
    if state.running.swap(true, Ordering::SeqCst) {
        return Err("Proses AI lain sedang berjalan.".into());
    }
    state.cancelled.store(false, Ordering::SeqCst);
    let worker = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let state = worker.state::<SttState>();
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or_default();
        let work = std::env::temp_dir().join(format!("simpleve-stt-{stamp}"));
        let report = |p: f64| {
            let _ = worker.emit("stt-progress", p);
        };
        let result = fs::create_dir_all(&work)
            .map_err(|e| e.to_string())
            .and_then(|()| mix(&state, &pieces, samples, &work))
            .and_then(|wav| recognize(&state, &wav, &model_dir, report));
        let _ = fs::remove_dir_all(&work);
        result
    })
    .await;
    state.running.store(false, Ordering::SeqCst);
    result.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn cancel_transcribe(state: State<'_, SttState>) {
    state.cancelled.store(true, Ordering::SeqCst);
    if let Some(child) = state.child.lock().unwrap().as_mut() {
        kill_tree(child);
    }
}

/// Mesin suara berjalan sebagai proses anak dari Python; matikan sekalian.
fn kill_tree(child: &mut Child) {
    let _ = tool("taskkill").args(["/T", "/F", "/PID", &child.id().to_string()]).output();
    let _ = child.kill();
}
