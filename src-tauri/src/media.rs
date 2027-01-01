use std::{fs, path::Path, process::Command};

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaInfo {
    name: String,
    path: String,
    duration: f64,
    width: u64,
    height: u64,
    fps: f64,
    has_audio: bool,
    /// WebView2 tidak bisa memutar file aslinya.
    needs_proxy: bool,
    /// Bisa diputar, tapi berat sehingga proxy membantu.
    heavy: bool,
}

pub fn tool(name: &str) -> Command {
    let mut cmd = Command::new(name);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // tanpa jendela konsol
    }
    cmd
}

fn run(mut cmd: Command) -> Result<Vec<u8>, String> {
    let out = cmd.output().map_err(|e| format!("FFmpeg tidak bisa dijalankan: {e}"))?;
    if out.status.success() {
        Ok(out.stdout)
    } else {
        let err = String::from_utf8_lossy(&out.stderr);
        Err(err.lines().last().unwrap_or("FFmpeg gagal").to_string())
    }
}

fn ratio(text: &str) -> f64 {
    match text.split_once('/') {
        Some((a, b)) => match (a.parse::<f64>(), b.parse::<f64>()) {
            (Ok(a), Ok(b)) if b != 0.0 => a / b,
            _ => 0.0,
        },
        None => 0.0,
    }
}

fn needs_proxy(ext: &str, vcodec: &str, pix_fmt: &str, acodec: Option<&str>) -> bool {
    let video_ok = matches!(vcodec, "h264" | "vp8" | "vp9" | "av1")
        && matches!(pix_fmt, "yuv420p" | "yuvj420p");
    let audio_ok = matches!(acodec, None | Some("aac" | "mp3" | "opus" | "vorbis"));
    !(matches!(ext, "mp4" | "mov" | "webm") && video_ok && audio_ok)
}

fn parse_probe(path: &str, json: &Value) -> Result<MediaInfo, String> {
    let file = Path::new(path);
    let name = file.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let streams = json["streams"].as_array().cloned().unwrap_or_default();
    let video = streams
        .iter()
        .find(|s| s["codec_type"] == "video" && s["disposition"]["attached_pic"] != 1)
        .ok_or_else(|| format!("{name}: tidak berisi video"))?;
    let audio = streams.iter().find(|s| s["codec_type"] == "audio");
    let duration: f64 = json["format"]["duration"]
        .as_str()
        .and_then(|d| d.parse().ok())
        .filter(|d| *d > 0.0)
        .ok_or_else(|| format!("{name}: durasi tidak terbaca"))?;
    let (mut width, mut height) = (
        video["width"].as_u64().unwrap_or(0),
        video["height"].as_u64().unwrap_or(0),
    );
    let rotated = video["side_data_list"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|d| d["rotation"].as_i64().is_some_and(|r| r.abs() % 180 == 90));
    if rotated {
        std::mem::swap(&mut width, &mut height);
    }
    let ext = file.extension().unwrap_or_default().to_string_lossy().to_lowercase();
    Ok(MediaInfo {
        duration,
        width,
        height,
        fps: ratio(video["avg_frame_rate"].as_str().unwrap_or("")),
        has_audio: audio.is_some(),
        needs_proxy: needs_proxy(
            &ext,
            video["codec_name"].as_str().unwrap_or(""),
            video["pix_fmt"].as_str().unwrap_or(""),
            audio.and_then(|a| a["codec_name"].as_str()),
        ),
        heavy: width.max(height) > 1920,
        path: path.to_string(),
        name,
    })
}

async fn blocking<T: Send + 'static>(
    job: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn probe_media(path: String) -> Result<MediaInfo, String> {
    blocking(move || {
        let mut cmd = tool("ffprobe");
        cmd.args(["-v", "error", "-print_format", "json", "-show_format", "-show_streams"])
            .arg(&path);
        let out = run(cmd).map_err(|_| {
            let name = Path::new(&path).file_name().unwrap_or_default().to_string_lossy().into_owned();
            format!("{name}: tidak bisa dibaca sebagai video")
        })?;
        parse_probe(&path, &serde_json::from_slice(&out).map_err(|e| e.to_string())?)
    })
    .await
}

/// Nama file cache berasal dari id media; tolak karakter yang bisa keluar dari folder.
fn cache_file(dir: &str, folder: &str, id: &str, ext: &str) -> Result<std::path::PathBuf, String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("Id media tidak sah".into());
    }
    let folder = Path::new(dir).join(folder);
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    Ok(folder.join(format!("{id}.{ext}")))
}

#[tauri::command]
pub async fn make_thumbnail(
    app: AppHandle,
    dir: String,
    media_id: String,
    path: String,
    duration: f64,
) -> Result<String, String> {
    let out = blocking(move || {
        let out = cache_file(&dir, "thumbs", &media_id, "jpg")?;
        let mut cmd = tool("ffmpeg");
        cmd.args(["-v", "error", "-y", "-ss", &format!("{:.3}", (duration * 0.1).min(3.0)), "-i"])
            .arg(&path)
            .args(["-frames:v", "1", "-vf", "scale=320:-2"])
            .arg(&out);
        run(cmd)?;
        Ok(out.to_string_lossy().into_owned())
    })
    .await?;
    app.asset_protocol_scope().allow_file(&out).map_err(|e| e.to_string())?;
    Ok(out)
}

fn encode_proxy(input: &str, out: &Path, encoder: &[&str]) -> Result<(), String> {
    let mut cmd = tool("ffmpeg");
    cmd.args(["-v", "error", "-y", "-i"])
        .arg(input)
        .args(["-map", "0:v:0", "-map", "0:a:0?", "-vf"])
        .arg("scale=w='min(1280,iw)':h='min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p")
        .args(encoder)
        // keyframe rapat supaya geser posisi di preview cepat
        .args(["-g", "30", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"])
        .arg(out);
    run(cmd).map(|_| ())
}

#[tauri::command]
pub async fn make_proxy(
    app: AppHandle,
    dir: String,
    media_id: String,
    path: String,
) -> Result<String, String> {
    let out = blocking(move || {
        let out = cache_file(&dir, "proxy", &media_id, "mp4")?;
        let tmp = out.with_extension("tmp.mp4");
        encode_proxy(&path, &tmp, &["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "26"])
            .or_else(|_| encode_proxy(&path, &tmp, &["-c:v", "libx264", "-preset", "veryfast", "-crf", "24"]))
            .inspect_err(|_| {
                let _ = fs::remove_file(&tmp);
            })?;
        fs::rename(&tmp, &out).map_err(|e| e.to_string())?;
        Ok(out.to_string_lossy().into_owned())
    })
    .await?;
    app.asset_protocol_scope().allow_file(&out).map_err(|e| e.to_string())?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn proxy_hanya_untuk_yang_tidak_didukung() {
        assert!(!needs_proxy("mp4", "h264", "yuv420p", Some("aac")));
        assert!(!needs_proxy("webm", "vp9", "yuv420p", Some("opus")));
        assert!(!needs_proxy("mov", "h264", "yuv420p", None));
        assert!(needs_proxy("mov", "prores", "yuv422p10le", Some("pcm_s16le")));
        assert!(needs_proxy("mp4", "hevc", "yuv420p", Some("aac")));
        assert!(needs_proxy("mp4", "h264", "yuv420p10le", Some("aac")));
        assert!(needs_proxy("mov", "h264", "yuv420p", Some("pcm_s16le")));
    }

    #[test]
    fn id_cache_tidak_boleh_keluar_folder() {
        assert!(cache_file("x", "proxy", "..\\a", "mp4").is_err());
        assert!(cache_file("x", "proxy", "", "mp4").is_err());
    }
}
