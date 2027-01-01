//! Ekspor: tiap potongan dirender ke file sementara dengan jumlah frame dan
//! sampel audio yang persis, lalu disambung. Video tidak di-encode dua kali.

use std::{
    fs,
    io::{BufRead, BufReader, BufWriter, Read, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Mutex,
    },
};

use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::media::tool;

const SAMPLE_RATE: u64 = 48_000;
const CANCELLED: &str = "Dibatalkan";

#[derive(Default)]
pub struct ExportState {
    running: AtomicBool,
    cancel: AtomicBool,
    child: Mutex<Option<Child>>,
}

#[derive(Deserialize, Clone, Default)]
pub struct Crop {
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Piece {
    path: String,
    from: f64,
    length: f64,
    speed: f64,
    volume: f64,
    has_audio: bool,
    fade_in: f64,
    fade_out: f64,
}

#[derive(Deserialize, Clone)]
pub struct Segment {
    #[serde(flatten)]
    piece: Piece,
    frames: u64,
    freeze: bool,
    rotate: u32,
    flip: bool,
    crop: Crop,
    width: u32,
    height: u32,
    x: i64,
    y: i64,
    blur: bool,
    color: String,
    #[serde(default)]
    adjust: Option<[f64; 3]>,
    #[serde(default)]
    mix: Option<Mix>,
}

/// Cross dissolve: gambar klip sebelumnya di bawah potongan ini.
#[derive(Deserialize, Clone)]
pub struct Mix {
    tail: Box<Segment>,
    frames: u64,
    offset: u64,
}

#[derive(Deserialize, Clone)]
#[serde(untagged)]
pub enum Part {
    Clip(Box<Segment>),
    Blank { frames: u64 },
}

impl Part {
    fn frames(&self) -> u64 {
        match self {
            Part::Clip(s) => s.frames,
            Part::Blank { frames } => *frames,
        }
    }
}

/// Gambar, B-roll, atau teks di atas video utama.
#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Layer {
    start: u64,
    frames: u64,
    /// Kosong untuk teks; gambarnya ada di `png`.
    path: String,
    png: String,
    still: bool,
    alpha: bool,
    from: f64,
    speed: f64,
    rotate: u32,
    flip: bool,
    crop: Crop,
    width: u32,
    height: u32,
    x: i64,
    y: i64,
    fade_in: f64,
    fade_out: f64,
    #[serde(default)]
    adjust: Option<[f64; 3]>,
    /// Kotak blur atas gambar di bawahnya; tanpa file.
    #[serde(default)]
    blur: bool,
}

#[derive(Deserialize, Clone)]
pub struct Cue {
    image: usize,
    frames: u64,
}

/// Semua caption sebagai satu deretan gambar, supaya hanya butuh satu input FFmpeg.
#[derive(Deserialize, Clone)]
pub struct Captions {
    images: Vec<String>,
    top: i64,
    sequence: Vec<Cue>,
}

#[derive(Deserialize, Clone)]
pub struct AudioPiece {
    #[serde(flatten)]
    pub(crate) piece: Piece,
    pub(crate) delay: u64,
    pub(crate) samples: u64,
    duck: bool,
}

impl AudioPiece {
    /// (mulai, panjang, file) bagian sumber yang dipakai.
    pub(crate) fn source(&self) -> (f64, f64, &str) {
        (self.piece.from, self.piece.length, &self.piece.path)
    }
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    output: String,
    encoder: String,
    video_kbps: u32,
    audio_kbps: u32,
    fps: u32,
    width: u32,
    height: u32,
    frames: u64,
    segments: Vec<Part>,
    audio: Vec<AudioPiece>,
    layers: Vec<Layer>,
    envelope: Vec<(f64, f64)>,
    captions: Captions,
}

#[derive(Serialize, Clone)]
struct Progress {
    percent: f64,
    stage: u8,
    encoder: &'static str,
}

#[derive(Serialize)]
pub struct Done {
    size: u64,
    encoder: &'static str,
}

fn color(text: &str) -> String {
    let hex = text.trim_start_matches('#');
    if hex.len() == 6 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        format!("0x{hex}")
    } else {
        "0x000000".into()
    }
}

/// Filter audio satu potongan, panjangnya tepat `samples`.
pub(crate) fn audio_chain(p: &Piece, samples: u64) -> String {
    let mut f = format!("aresample={SAMPLE_RATE}:first_pts=0");
    // atempo menjaga nada suara; satu filter paling lambat 0,5x.
    let mut speed = p.speed;
    while speed < 0.5 {
        f += ",atempo=0.5";
        speed /= 0.5;
    }
    if (speed - 1.0).abs() > 1e-6 {
        f += &format!(",atempo={speed:.6}");
    }
    // Mono diperdengarkan penuh di kedua telinga, sama seperti preview.
    f += ",pan=stereo|FL<FL+FC+0.707*BL+0.707*SL|FR<FR+FC+0.707*BR+0.707*SR";
    f += &format!(
        ",volume={:.4},aformat=sample_fmts=s16:channel_layouts=stereo,apad,atrim=end_sample={samples},asetpts=N/SR/TB",
        p.volume
    );
    let seconds = samples as f64 / SAMPLE_RATE as f64;
    if p.fade_in > 0.0 {
        f += &format!(",afade=t=in:st=0:d={:.4}", p.fade_in);
    }
    if p.fade_out > 0.0 {
        f += &format!(",afade=t=out:st={:.4}:d={:.4}", (seconds - p.fade_out).max(0.0), p.fade_out);
    }
    f
}

/// Gambar penuh satu klip dari input nomor `input`, keluar di label [base{tag}].
fn video_graph(s: &Segment, plan: &Plan, input: usize, tag: &str) -> String {
    let fps = plan.fps;
    let (fw, fh) = (plan.width, plan.height);
    let mut pre = String::new();
    if s.freeze {
        pre += "trim=end_frame=1,";
    }
    pre += &format!("setpts=PTS/{:.6},fps={fps}:start_time=0", s.piece.speed);
    pre += &orient(s.rotate, s.flip, &s.crop);
    let adjust = adjust_filter(s.adjust);
    let rgb = if adjust.is_empty() { "" } else { ",format=rgb24" };
    let fg = format!("scale={}:{},setsar=1{rgb}{adjust}", s.width, s.height);
    let mut graph = if s.blur {
        // Sama dengan preview: gambar diperbesar menutupi bingkai lalu diburamkan 3% lebar.
        format!(
            "[{input}:v:0]{pre},split=2[a{tag}][b{tag}];[a{tag}]{fg}[fg{tag}];[b{tag}]scale={fw}:{fh}:force_original_aspect_ratio=increase,crop={fw}:{fh},gblur=sigma={:.2},setsar=1{rgb}{adjust}[bg{tag}];",
            fw as f64 * 0.03
        )
    } else {
        format!(
            "color=c={}:s={fw}x{fh}:r={fps}[bg{tag}];[{input}:v:0]{pre},{fg}[fg{tag}];",
            color(&s.color)
        )
    };
    graph += &format!(
        "[bg{tag}][fg{tag}]overlay=x={}:y={},tpad=stop=-1:stop_mode=clone,trim=end_frame={},setpts=N/({fps}*TB)",
        s.x, s.y, s.frames
    );
    let seconds = s.frames as f64 / fps as f64;
    if s.piece.fade_in > 0.0 {
        graph += &format!(",fade=t=in:st=0:d={:.4}", s.piece.fade_in);
    }
    if s.piece.fade_out > 0.0 {
        graph += &format!(
            ",fade=t=out:st={:.4}:d={:.4}",
            (seconds - s.piece.fade_out).max(0.0),
            s.piece.fade_out
        );
    }
    graph + &format!(",format=yuv420p[base{tag}]")
}

/// Kecerahan, kontras, saturasi dengan rumus filter CSS (dipakai preview), di ruang RGB.
/// Hasilnya diawali koma; kosong jika tidak ada perubahan.
fn adjust_filter(adjust: Option<[f64; 3]>) -> String {
    let Some([b, c, s]) = adjust else { return String::new() };
    let level = format!("clip((clip(val*{b:.4},0,255)-127.5)*{c:.4}+127.5,0,255)");
    // Matriks saturate() menurut spesifikasi CSS.
    let m = [
        0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
        0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
        0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
    ];
    let keys = ["rr", "rg", "rb", "gr", "gg", "gb", "br", "bg", "bb"];
    let mixer: Vec<String> = keys.iter().zip(m).map(|(k, v)| format!("{k}={v:.4}")).collect();
    format!(",lutrgb=r='{level}':g='{level}':b='{level}',colorchannelmixer={}", mixer.join(":"))
}

/// Putar, balik, dan potong, dengan urutan yang sama seperti preview.
fn orient(rotate: u32, flip: bool, c: &Crop) -> String {
    let mut f = String::from(match rotate {
        90 => ",transpose=1",
        180 => ",hflip,vflip",
        270 => ",transpose=2",
        _ => "",
    });
    if flip {
        f += ",hflip";
    }
    f + &format!(
        ",crop=w=iw*{:.6}:h=ih*{:.6}:x=iw*{:.6}:y=ih*{:.6}",
        1.0 - c.left - c.right,
        1.0 - c.top - c.bottom,
        c.left,
        c.top
    )
}

/// Tumpuk lapisan yang terlihat di potongan mulai frame `start` sepanjang `length` frame.
/// `input` adalah nomor input FFmpeg berikutnya.
fn add_layers(cmd: &mut Command, plan: &Plan, work: &Path, start: u64, length: u64, mut input: usize) -> String {
    let fps = plan.fps as f64;
    let mut graph = String::new();
    let mut current = String::from("base");
    for (i, layer) in plan.layers.iter().enumerate() {
        let first = layer.start.max(start);
        let last = (layer.start + layer.frames).min(start + length);
        if first >= last {
            continue;
        }
        let count = last - first;
        // Bagian lapisan yang sudah lewat sebelum potongan ini.
        let skip = (first - layer.start) as f64 / fps;
        if layer.blur {
            // Potong bagian di bawah kotak, buramkan, lalu tempel kembali pada rentang frame-nya.
            let (w, h, x, y) = (layer.width, layer.height, layer.x, layer.y);
            let sigma = plan.width.min(plan.height) as f64 * 0.03;
            graph += &format!(
                ";[{current}]split[o{i}a][o{i}b];[o{i}b]crop={w}:{h}:{x}:{y},gblur=sigma={sigma:.2}:steps=3[o{i}c];[o{i}a][o{i}c]overlay=x={x}:y={y}:enable='between(n,{},{})'[o{i}]",
                first - start,
                last - start - 1
            );
            current = format!("o{i}");
            continue;
        }
        if layer.path.is_empty() {
            cmd.arg("-i").arg(work.join(format!("layer{i}.png")));
        } else if layer.still {
            cmd.arg("-i").arg(&layer.path);
        } else {
            let from = layer.from + skip * layer.speed;
            let seconds = count as f64 / fps * layer.speed + 0.5;
            // Decoder VP9 bawaan membuang alpha.
            if layer.alpha {
                cmd.args(["-c:v", "libvpx-vp9"]);
            }
            cmd.args(["-ss", &format!("{from:.6}"), "-t", &format!("{seconds:.6}"), "-i"])
                .arg(&layer.path);
        }
        graph += &format!(";[{input}:v:0]");
        if layer.still {
            graph += &format!("loop=loop=-1:size=1,setpts=N/({}*TB)", plan.fps);
        } else {
            graph += &format!("setpts=PTS/{:.6},fps={}:start_time=0", layer.speed, plan.fps);
        }
        if !layer.path.is_empty() {
            graph += &orient(layer.rotate, layer.flip, &layer.crop);
        }
        graph += &format!(
            ",scale={}:{},setsar=1,format=rgba{},trim=end_frame={count},setpts=PTS-STARTPTS+{skip:.6}/TB",
            layer.width, layer.height, adjust_filter(layer.adjust)
        );
        // Fade dihitung dari awal lapisan, jadi tetap benar walau terbagi dua potongan.
        let seconds = layer.frames as f64 / fps;
        if layer.fade_in > 0.0 {
            graph += &format!(",fade=t=in:st=0:d={:.4}:alpha=1", layer.fade_in);
        }
        if layer.fade_out > 0.0 {
            graph += &format!(
                ",fade=t=out:st={:.4}:d={:.4}:alpha=1",
                (seconds - layer.fade_out).max(0.0),
                layer.fade_out
            );
        }
        graph += &format!(",setpts=PTS-STARTPTS+{:.6}/TB[l{i}]", (first - start) as f64 / fps);
        graph += &format!(";[{current}][l{i}]overlay=x={}:y={}:eof_action=pass[o{i}]", layer.x, layer.y);
        current = format!("o{i}");
        input += 1;
    }
    if let Some(list) = caption_list(&plan.captions.sequence, plan.fps, start, length) {
        let file = work.join(format!("captions{start}.txt"));
        // Kegagalan menulis akan terlihat sebagai error FFmpeg "file tidak ditemukan".
        let _ = fs::write(&file, list);
        cmd.args(["-safe", "0", "-f", "concat", "-i"]).arg(&file);
        graph += &format!(
            ";[{input}:v:0]fps={}:start_time=0,format=rgba,trim=end_frame={length},setpts=PTS-STARTPTS[cc];[{current}][cc]overlay=x=0:y={}:eof_action=pass[oc]",
            plan.fps, plan.captions.top
        );
        current = "oc".into();
    }
    graph + &format!(";[{current}]format=yuv420p[v]")
}

/// Daftar gambar caption untuk potongan mulai `start` sepanjang `length` frame;
/// None jika potongan itu tidak punya caption.
fn caption_list(sequence: &[Cue], fps: u32, start: u64, length: u64) -> Option<String> {
    let mut list = String::from("ffconcat version 1.0\n");
    let mut at = 0;
    let mut last = 0;
    let mut visible = false;
    for cue in sequence {
        let from = at.max(start);
        let to = (at + cue.frames).min(start + length);
        at += cue.frames;
        if from >= to {
            continue;
        }
        visible |= cue.image > 0;
        last = cue.image;
        // option framerate membuat batas waktunya tepat per frame.
        list += &format!(
            "file cap{}.png\noption framerate {fps}\nduration {:.6}\n",
            cue.image,
            (to - from) as f64 / fps as f64
        );
    }
    list += &format!("file cap{last}.png\noption framerate {fps}\n");
    visible.then_some(list)
}

/// Gain musik sebagai audio, dikalikan dengan suara musik.
fn write_envelope(file: &Path, points: &[(f64, f64)], samples: u64) -> std::io::Result<()> {
    let mut out = BufWriter::new(fs::File::create(file)?);
    let mut next = 0;
    for n in 0..samples {
        let t = n as f64 / SAMPLE_RATE as f64;
        while next < points.len() && points[next].0 < t {
            next += 1;
        }
        let gain = if next == points.len() || next == 0 {
            1.0
        } else {
            let (t0, g0) = points[next - 1];
            let (t1, g1) = points[next];
            if t1 == t0 { g1 } else { g0 + (g1 - g0) * (t - t0) / (t1 - t0) }
        };
        let bytes = (gain as f32).to_le_bytes();
        out.write_all(&bytes)?;
        out.write_all(&bytes)?;
    }
    out.flush()
}

fn encoder_args(cmd: &mut Command, plan: &Plan, nvenc: bool) {
    let rate = plan.video_kbps;
    if nvenc {
        cmd.args(["-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr"]);
    } else {
        cmd.args(["-c:v", "libx264", "-preset", "medium"]);
    }
    cmd.args(["-b:v", &format!("{rate}k")])
        .args(["-maxrate", &format!("{}k", rate * 3 / 2)])
        .args(["-bufsize", &format!("{}k", rate * 2)])
        // tanpa B-frame supaya sambungan antar potongan rapi
        .args(["-bf", "0", "-profile:v", "high", "-pix_fmt", "yuv420p"]);
}

fn segment_command(part: &Part, plan: &Plan, work: &Path, start: u64, nvenc: bool, out: &Path) -> Command {
    let mut cmd = tool("ffmpeg");
    cmd.args(["-v", "error", "-y"]);
    let samples = part.frames() * SAMPLE_RATE / plan.fps as u64;
    let silence = format!("anullsrc=r={SAMPLE_RATE}:cl=stereo");
    let mut inputs = 1;
    let mut graph = match part {
        Part::Blank { .. } => {
            let black = format!("color=c=black:s={}x{}:r={}", plan.width, plan.height, plan.fps);
            cmd.args(["-f", "lavfi", "-i", &black, "-f", "lavfi", "-i", &silence]);
            inputs = 2;
            format!("[0:v]format=yuv420p[base];[1:a]atrim=end_sample={samples}[a]")
        }
        Part::Clip(s) => {
            let p = &s.piece;
            cmd.args(["-ss", &format!("{:.6}", p.from), "-t", &format!("{:.6}", p.length + 0.5), "-i"])
                .arg(&p.path);
            let audio = if p.has_audio && p.volume > 0.0 {
                format!("[0:a:0]{}[a]", audio_chain(p, samples))
            } else {
                cmd.args(["-f", "lavfi", "-i", &silence]);
                inputs = 2;
                format!("[1:a]atrim=end_sample={samples}[a]")
            };
            let video = match &s.mix {
                None => video_graph(s, plan, 0, ""),
                Some(mix) => {
                    let t = &mix.tail.piece;
                    cmd.args(["-ss", &format!("{:.6}", t.from), "-t", &format!("{:.6}", t.length + 0.5), "-i"])
                        .arg(&t.path);
                    let under = video_graph(&mix.tail, plan, inputs, "t");
                    let over = video_graph(s, plan, 0, "m");
                    inputs += 1;
                    // Klip baru muncul di atas klip lama, dengan hitungan yang sama seperti preview.
                    let fps = plan.fps as f64;
                    format!(
                        "{under};{over};[basem]format=yuva420p,setpts=PTS+{:.6}/TB,fade=t=in:st=0:d={:.4}:alpha=1,setpts=PTS-STARTPTS[top];[baset][top]overlay,format=yuv420p[base]",
                        mix.offset as f64 / fps,
                        mix.frames as f64 / fps
                    )
                }
            };
            format!("{video};{audio}")
        }
    };
    graph += &add_layers(&mut cmd, plan, work, start, part.frames(), inputs);
    cmd.args(["-filter_complex", &graph, "-map", "[v]", "-map", "[a]"])
        .args(["-frames:v", &part.frames().to_string()]);
    encoder_args(&mut cmd, plan, nvenc);
    cmd.args(["-c:a", "pcm_s16le", "-video_track_timescale", "90000"]).arg(out);
    cmd
}

/// Jalankan FFmpeg, laporkan jumlah frame yang selesai, dan bisa dibatalkan.
fn run(state: &ExportState, mut cmd: Command, mut on_frame: impl FnMut(u64)) -> Result<(), String> {
    cmd.args(["-progress", "pipe:1", "-nostats"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("FFmpeg tidak bisa dijalankan: {e}"))?;
    let stdout = child.stdout.take().unwrap();
    let mut stderr = child.stderr.take().unwrap();
    let errors = std::thread::spawn(move || {
        let mut text = String::new();
        let _ = stderr.read_to_string(&mut text);
        text
    });
    *state.child.lock().unwrap() = Some(child);
    // Pembatalan bisa datang tepat sebelum proses disimpan.
    if state.cancel.load(Ordering::SeqCst) {
        kill(state);
    }
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        if let Some(n) = line.strip_prefix("frame=").and_then(|n| n.trim().parse().ok()) {
            on_frame(n);
        }
    }
    let status = state.child.lock().unwrap().take().unwrap().wait();
    if state.cancel.load(Ordering::SeqCst) {
        return Err(CANCELLED.into());
    }
    let text = errors.join().unwrap_or_default();
    match status {
        Ok(s) if s.success() => Ok(()),
        _ => Err(text.lines().last().unwrap_or("FFmpeg gagal").to_string()),
    }
}

fn kill(state: &ExportState) {
    if let Some(child) = state.child.lock().unwrap().as_mut() {
        let _ = child.kill();
    }
}

fn render(
    state: &ExportState,
    plan: &Plan,
    work: &Path,
    partial: &Path,
    nvenc: bool,
    report: &dyn Fn(f64, u8, &'static str),
) -> Result<(), String> {
    let encoder = if nvenc { "GPU" } else { "CPU" };
    let total = plan.frames.max(1) as f64;
    let mut done = 0;
    let mut list = String::new();
    report(0.0, 1, encoder);
    write_layers(plan, work)?;
    for (i, image) in plan.captions.images.iter().enumerate() {
        let png = base64::engine::general_purpose::STANDARD
            .decode(image)
            .map_err(|e| e.to_string())?;
        fs::write(work.join(format!("cap{i}.png")), png).map_err(|e| e.to_string())?;
    }
    for (i, part) in plan.segments.iter().enumerate() {
        let name = format!("seg{i:05}.mov");
        let cmd = segment_command(part, plan, work, done, nvenc, &work.join(&name));
        run(state, cmd, |n| {
            report((done + n.min(part.frames())) as f64 / total * 92.0, 2, encoder)
        })?;
        done += part.frames();
        list += &format!("file '{name}'\n");
    }
    fs::write(work.join("list.txt"), list).map_err(|e| e.to_string())?;

    report(92.0, 3, encoder);
    let mut cmd = tool("ffmpeg");
    cmd.args(["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i"])
        .arg(work.join("list.txt"));
    let mut graph = String::new();
    let mut inputs = vec![String::from("[0:a]")];
    let mut ducked = String::new();
    let mut ducked_count = 0;
    for (i, a) in plan.audio.iter().enumerate() {
        cmd.args(["-ss", &format!("{:.6}", a.piece.from), "-t", &format!("{:.6}", a.piece.length), "-i"])
            .arg(&a.piece.path);
        graph += &format!(
            "[{n}:a:0]{},adelay={}S:all=1[a{n}];",
            audio_chain(&a.piece, a.samples),
            a.delay,
            n = i + 1
        );
        if a.duck && !plan.envelope.is_empty() {
            ducked += &format!("[a{}]", i + 1);
            ducked_count += 1;
        } else {
            inputs.push(format!("[a{}]", i + 1));
        }
    }
    if ducked_count > 0 {
        // Musik digabung dulu, lalu dikalikan dengan kurva pengecilan.
        let samples = plan.frames * SAMPLE_RATE / plan.fps as u64;
        let gain = work.join("gain.f32");
        write_envelope(&gain, &plan.envelope, samples).map_err(|e| e.to_string())?;
        cmd.args(["-f", "f32le", "-ar", "48000", "-ac", "2", "-i"]).arg(&gain);
        graph += &format!(
            "{ducked}amix=inputs={ducked_count}:normalize=0:duration=longest,apad,atrim=end_sample={samples}[bus];[bus][{}:a]amultiply[music];",
            plan.audio.len() + 1
        );
        inputs.push("[music]".into());
    }
    if plan.audio.is_empty() {
        cmd.args(["-map", "0:v", "-map", "0:a"]);
    } else {
        graph += &format!(
            "{}amix=inputs={}:normalize=0:duration=first,alimiter=limit=0.98:level=disabled[a]",
            inputs.concat(),
            inputs.len()
        );
        // lewat file supaya baris perintah tidak terlalu panjang
        fs::write(work.join("filter.txt"), graph).map_err(|e| e.to_string())?;
        cmd.arg("-/filter_complex")
            .arg(work.join("filter.txt"))
            .args(["-map", "0:v", "-map", "[a]"]);
    }
    cmd.args(["-c:v", "copy", "-c:a", "aac", "-b:a", &format!("{}k", plan.audio_kbps)])
        .args(["-ar", "48000", "-movflags", "+faststart", "-f", "mp4"])
        .arg(partial);
    run(state, cmd, |n| report(92.0 + (n as f64 / total).min(1.0) * 8.0, 3, encoder))
}

/// Ekspor tidak boleh menimpa video sumber.
fn check(plan: &Plan) -> Result<(), String> {
    let output = Path::new(&plan.output);
    if !output.extension().is_some_and(|e| e.eq_ignore_ascii_case("mp4")) {
        return Err("Nama file hasil harus berakhiran .mp4".into());
    }
    if plan.frames == 0 {
        return Err("Timeline masih kosong".into());
    }
    let target = fs::canonicalize(output).ok();
    let sources = plan
        .segments
        .iter()
        .filter_map(|p| match p {
            Part::Clip(s) => Some(&s.piece.path),
            Part::Blank { .. } => None,
        })
        .chain(plan.audio.iter().map(|a| &a.piece.path))
        .chain(plan.layers.iter().map(|l| &l.path).filter(|p| !p.is_empty()));
    for source in sources {
        let real = fs::canonicalize(source).map_err(|_| format!("File tidak ditemukan: {source}"))?;
        if Some(&real) == target.as_ref() {
            return Err("File hasil sama dengan video sumber. Pilih nama lain.".into());
        }
    }
    Ok(())
}

fn export(state: &ExportState, plan: &Plan, report: &dyn Fn(f64, u8, &'static str)) -> Result<Done, String> {
    check(plan)?;
    let output = PathBuf::from(&plan.output);
    if let Some(parent) = output.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Folder hasil tidak bisa dibuat: {e}"))?;
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis();
    let work = std::env::temp_dir().join(format!("simpleve-render-{stamp}"));
    fs::create_dir_all(&work).map_err(|e| e.to_string())?;
    let partial = output.with_extension(format!("{stamp}.part"));

    let mut nvenc = plan.encoder == "nvenc";
    let mut result = render(state, plan, &work, &partial, nvenc, report);
    // Cadangan CPU jika NVENC gagal.
    if nvenc && matches!(&result, Err(e) if e != CANCELLED) {
        nvenc = false;
        result = render(state, plan, &work, &partial, nvenc, report);
    }
    let result = result.and_then(|_| {
        fs::rename(&partial, &output).map_err(|e| format!("File hasil tidak bisa ditulis: {e}"))
    });
    let _ = fs::remove_dir_all(&work);
    if result.is_err() {
        let _ = fs::remove_file(&partial);
    }
    result?;
    report(100.0, 3, if nvenc { "GPU" } else { "CPU" });
    Ok(Done {
        size: fs::metadata(&output).map_err(|e| e.to_string())?.len(),
        encoder: if nvenc { "GPU" } else { "CPU" },
    })
}

#[tauri::command]
pub async fn start_export(app: AppHandle, plan: Plan) -> Result<Done, String> {
    let state = app.state::<ExportState>();
    if state.running.swap(true, Ordering::SeqCst) {
        return Err("Masih ada ekspor yang berjalan".into());
    }
    state.cancel.store(false, Ordering::SeqCst);
    let worker = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let state = worker.state::<ExportState>();
        export(&state, &plan, &|percent, stage, encoder| {
            let _ = worker.emit("export-progress", Progress { percent, stage, encoder });
        })
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|r| r);
    state.running.store(false, Ordering::SeqCst);
    result
}

/// Satu frame (`plan` berisi satu frame) sebagai PNG base64, untuk thumbnail.
#[tauri::command]
pub async fn render_frame(plan: Plan) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        static NUMBER: AtomicUsize = AtomicUsize::new(0);
        let number = NUMBER.fetch_add(1, Ordering::SeqCst);
        let work = std::env::temp_dir().join(format!("simpleve-frame-{}-{number}", std::process::id()));
        fs::create_dir_all(&work).map_err(|e| e.to_string())?;
        let result = frame_png(&plan, &work);
        let _ = fs::remove_dir_all(&work);
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

fn frame_png(plan: &Plan, work: &Path) -> Result<String, String> {
    write_layers(plan, work)?;
    let movie = work.join("frame.mov");
    let part = plan.segments.first().ok_or("Tidak ada gambar di posisi itu")?;
    crate::media::run(segment_command(part, plan, work, 0, false, &movie))?;
    let mut cmd = tool("ffmpeg");
    cmd.args(["-v", "error", "-i"])
        .arg(&movie)
        .args(["-vf", "scale=in_color_matrix=bt709", "-frames:v", "1", "-c:v", "png", "-f", "image2pipe", "-"]);
    Ok(base64::engine::general_purpose::STANDARD.encode(crate::media::run(cmd)?))
}

/// Simpan thumbnail (PNG atau JPG) yang digambar di kanvas.
#[tauri::command]
pub fn write_image(path: String, data: String) -> Result<(), String> {
    let file = Path::new(&path);
    let ext = file.extension().unwrap_or_default().to_string_lossy().to_lowercase();
    if !matches!(ext.as_str(), "png" | "jpg" | "jpeg") {
        return Err("Thumbnail harus berformat PNG atau JPG".into());
    }
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
    fs::write(file, bytes).map_err(|e| e.to_string())
}

/// Gambar lapisan teks dikirim sebagai base64.
fn write_layers(plan: &Plan, work: &Path) -> Result<(), String> {
    for (i, layer) in plan.layers.iter().enumerate().filter(|(_, l)| l.path.is_empty() && !l.blur) {
        let png = base64::engine::general_purpose::STANDARD
            .decode(&layer.png)
            .map_err(|e| e.to_string())?;
        fs::write(work.join(format!("layer{i}.png")), png).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn cancel_export(app: AppHandle) {
    let state = app.state::<ExportState>();
    state.cancel.store(true, Ordering::SeqCst);
    kill(&state);
}

#[tauri::command]
pub fn file_exists(path: String) -> bool {
    Path::new(&path).exists()
}

#[tauri::command]
pub fn reveal_file(path: String) -> Result<(), String> {
    let mut cmd = Command::new("explorer");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.raw_arg(format!("/select,\"{path}\""));
    }
    cmd.spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn piece(speed: f64) -> Piece {
        Piece {
            path: "a.mp4".into(),
            from: 0.0,
            length: 1.0,
            speed,
            volume: 1.0,
            has_audio: true,
            fade_in: 0.0,
            fade_out: 0.5,
        }
    }

    #[test]
    fn audio_lambat_dirangkai_dan_panjangnya_pas() {
        let chain = audio_chain(&piece(0.25), 48_000);
        assert!(chain.contains("atempo=0.5,atempo=0.500000"));
        assert!(chain.contains("atrim=end_sample=48000"));
        assert!(chain.contains("afade=t=out:st=0.5000"));
    }

    #[test]
    fn warna_tidak_sah_jadi_hitam() {
        assert_eq!(color("#ff8800"), "0xff8800");
        assert_eq!(color("red;movie=x"), "0x000000");
    }

    #[test]
    fn daftar_caption_dipotong_per_segmen() {
        let cue = |image, frames| Cue { image, frames };
        let sequence = [cue(0, 30), cue(1, 60), cue(0, 30)];
        // potongan di tengah caption: hanya sisa 30 frame
        let list = caption_list(&sequence, 30, 60, 60).unwrap();
        assert!(list.contains("file cap1.png\noption framerate 30\nduration 1.000000\nfile cap0.png"));
        assert!(caption_list(&sequence, 30, 90, 30).is_none());
    }
}
