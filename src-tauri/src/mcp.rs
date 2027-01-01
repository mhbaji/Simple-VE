//! Jembatan asisten AI: menerima pemanggilan alat dari services/mcp/bridge.mjs
//! (hanya dari PC ini, dengan kunci) dan meneruskannya ke tampilan aplikasi.

use std::{
    collections::HashMap,
    fs,
    io::{BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, TcpListener, TcpStream},
    path::Path,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc,
    },
    time::Duration,
};

use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager};

use crate::settings::{config_dir, write_atomic};

const MAX_REQUEST: u64 = 4 * 1024 * 1024;
/// Render aset atau model AI bisa lama.
const WAIT: Duration = Duration::from_secs(30 * 60);

#[derive(Default)]
pub struct McpState {
    /// Penanda pendengar yang aktif dan portnya.
    listener: Mutex<Option<(Arc<AtomicBool>, u16)>>,
    replies: Mutex<HashMap<u64, mpsc::Sender<String>>>,
    next: AtomicU64,
}

#[tauri::command]
pub fn mcp_set(app: AppHandle, enabled: bool) -> Result<(), String> {
    let state = app.state::<McpState>();
    let mut listener = state.listener.lock().unwrap();
    let file = config_dir(&app)?.join("mcp.json");
    if !enabled {
        if let Some((active, port)) = listener.take() {
            active.store(false, Ordering::SeqCst);
            let _ = TcpStream::connect((Ipv4Addr::LOCALHOST, port)); // bangunkan accept
        }
        let _ = fs::remove_file(file);
        return Ok(());
    }
    if listener.is_some() {
        return Ok(());
    }
    let socket = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(|e| e.to_string())?;
    let port = socket.local_addr().map_err(|e| e.to_string())?.port();
    let mut random = [0u8; 24];
    getrandom::fill(&mut random).map_err(|e| e.to_string())?;
    let token: String = random.iter().map(|b| format!("{b:02x}")).collect();
    write_atomic(&file, &json!({ "port": port, "token": token }).to_string())?;

    let active = Arc::new(AtomicBool::new(true));
    *listener = Some((active.clone(), port));
    let app = app.clone();
    std::thread::spawn(move || {
        for stream in socket.incoming() {
            if !active.load(Ordering::SeqCst) {
                break;
            }
            let Ok(stream) = stream else { continue };
            let (app, token, active) = (app.clone(), token.clone(), active.clone());
            std::thread::spawn(move || serve(&app, stream, &token, &active));
        }
    });
    Ok(())
}

fn serve(app: &AppHandle, mut stream: TcpStream, token: &str, active: &AtomicBool) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let mut line = String::new();
    if BufReader::new((&stream).take(MAX_REQUEST)).read_line(&mut line).is_err() {
        return;
    }
    let request: Value = serde_json::from_str(&line).unwrap_or_default();
    // Tanpa kunci yang benar tidak ada jawaban sama sekali.
    if request["token"] != token || !active.load(Ordering::SeqCst) {
        return;
    }
    let state = app.state::<McpState>();
    let id = state.next.fetch_add(1, Ordering::SeqCst);
    let (sender, receiver) = mpsc::channel();
    state.replies.lock().unwrap().insert(id, sender);
    let reply = app
        .emit("mcp-call", json!({ "id": id, "name": request["name"], "args": request["args"] }))
        .map_err(|e| e.to_string())
        .and_then(|_| receiver.recv_timeout(WAIT).map_err(|_| "Aplikasi tidak menjawab".into()));
    state.replies.lock().unwrap().remove(&id);
    let reply = reply.unwrap_or_else(|e| json!({ "error": e }).to_string());
    let _ = stream.write_all(reply.as_bytes());
}

#[tauri::command]
pub fn mcp_reply(app: AppHandle, id: u64, reply: String) {
    if let Some(sender) = app.state::<McpState>().replies.lock().unwrap().remove(&id) {
        let _ = sender.send(reply);
    }
}

/// Lokasi skrip jembatan, untuk ditulis di konfigurasi asisten.
#[tauri::command]
pub fn mcp_bridge_path() -> String {
    // Di build pengembangan layanan ada di sebelah folder src-tauri.
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap_or(Path::new("."));
    path.join("services").join("mcp").join("bridge.mjs").to_string_lossy().into_owned()
}
