// Thumbnail: pilih frame, tambah judul atau aset, simpan PNG/JPG.
import { ask } from "../state/confirm";
import { convertFileSrc } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { Asset } from "../api";
import { short, timecode } from "../format";
import { frameSize } from "../render";
import { docDuration } from "../state/commands";
import { useStore } from "../state/store";
import { renderText, textImage, textPlacement } from "../textImage";
import { framePlan } from "../thumbnail";
import type { Ratio } from "../types";

const COUNT = 6;

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Gambar tidak bisa dibuka"));
    image.src = src;
  });
}

/** Frame tengah sebuah video aset (alpha tetap terbawa). */
function loadVideoFrame(src: string) {
  return new Promise<HTMLVideoElement>((resolve, reject) => {
    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.preload = "auto";
    video.onloadedmetadata = () => { video.currentTime = video.duration / 2; };
    video.onseeked = () => resolve(video);
    video.onerror = () => reject(new Error("Aset tidak bisa dibuka"));
    video.src = src;
  });
}

export function ThumbnailScreen() {
  const project = useStore((s) => s.open)!;
  const settings = useStore((s) => s.settings)!;
  const { fail } = useStore.getState();
  const { doc } = project.history;
  const duration = docDuration(doc);

  const [ratio, setRatio] = useState<Ratio>(doc.ratio);
  const [time, setTime] = useState(() => Math.min(useStore.getState().time, Math.max(0, duration - 0.05)));
  const [frame, setFrame] = useState<HTMLImageElement | null>(null);
  const [strip, setStrip] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [size, setSize] = useState(64);
  const [y, setY] = useState(-0.28);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [extra, setExtra] = useState("");
  const [sticker, setSticker] = useState<HTMLImageElement | HTMLVideoElement | null>(null);
  const [format, setFormat] = useState<"png" | "jpg">("png");
  const [saved, setSaved] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const times = Array.from({ length: COUNT }, (_, i) => (duration * (i + 0.5)) / COUNT);
  const full = frameSize(ratio, 1080);

  const grab = async (at: number, resolution: 720 | 1080) =>
    `data:image/png;base64,${await api.renderFrame(framePlan(doc, at, ratio, resolution, renderText))}`;

  useEffect(() => {
    let stale = false;
    (async () => {
      setStrip([]);
      for (const at of times) {
        const url = await grab(at, 720);
        if (stale) return;
        setStrip((s) => [...s, url]);
      }
    })().catch(fail);
    return () => { stale = true; };
  }, [ratio]);

  useEffect(() => {
    let stale = false;
    // Tunggu geseran berhenti sebelum memanggil FFmpeg.
    const timer = window.setTimeout(() => {
      grab(time, 1080).then(loadImage).then((image) => !stale && setFrame(image)).catch(fail);
    }, 150);
    return () => { stale = true; window.clearTimeout(timer); };
  }, [time, ratio]);

  useEffect(() => {
    api.listAssets(settings.libraryDir).then(setAssets).catch(fail);
  }, [settings.libraryDir]);
  const images = doc.media.filter((m) => m.kind === "image" && !project.missing.includes(m.path));

  useEffect(() => {
    let stale = false;
    setSticker(null);
    const asset = assets.find((a) => a.id === extra);
    const path = asset ? asset.file : images.find((m) => m.id === extra)?.path;
    if (!path) return;
    api.allowFiles([path])
      .then((): Promise<HTMLImageElement | HTMLVideoElement> => (asset ? loadVideoFrame(convertFileSrc(path)) : loadImage(convertFileSrc(path))))
      .then((element) => !stale && setSticker(element))
      .catch(fail);
    return () => { stale = true; };
  }, [extra, assets]);

  useEffect(() => {
    const ctx = canvas.current!.getContext("2d")!;
    ctx.clearRect(0, 0, full.width, full.height);
    if (frame) ctx.drawImage(frame, 0, 0, full.width, full.height);
    if (sticker) {
      const video = "videoWidth" in sticker;
      const w = video ? sticker.videoWidth : sticker.naturalWidth;
      const h = video ? sticker.videoHeight : sticker.naturalHeight;
      // Aset seukuran bingkai; gambar biasa diperkecil supaya frame tetap terlihat.
      const scale = Math.min(full.width / w, full.height / h) * (video ? 1 : 0.6);
      ctx.drawImage(sticker, (full.width - w * scale) / 2, (full.height - h * scale) / 2, w * scale, h * scale);
    }
    if (title.trim()) {
      const image = textImage({ content: title, font: "Segoe UI", size, color: "#ffffff", bold: true, shadow: true,
        background: false, backgroundColor: "#000000" }, full);
      const p = textPlacement(image, full, 0, y);
      ctx.drawImage(image, p.left, p.top);
    }
  });

  const save = async () => {
    const slug = project.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "video";
    const file = `${slug}-thumbnail.${format}`;
    const path = `${settings.outputDir}\\${file}`;
    if ((await api.fileExists(path)) && !(await ask(`${file} sudah ada. Timpa?`))) return;
    const data = canvas.current!.toDataURL(format === "png" ? "image/png" : "image/jpeg", 0.92).split(",")[1];
    await api.writeImage(path, data);
    setSaved(path);
  };

  return (
    <>
      <section className="thumbnail">
        <h2>Buat thumbnail</h2>
        <div className="thumb-stage">
          <canvas ref={canvas} width={full.width} height={full.height} aria-label="Pratinjau thumbnail" />
        </div>
        <label className="slider">
          <span><span>Posisi frame</span><span>{timecode(time)}</span></span>
          <input type="range" aria-label="Posisi frame" min={0} max={Math.max(0, duration - 0.05)} step={1 / 30}
            value={time} onChange={(e) => setTime(+e.target.value)} />
        </label>
        <div className="strip">
          {times.map((at, i) => (
            <button key={at} aria-label={`Frame ${short(at)}`} aria-pressed={Math.abs(time - at) < 0.01} onClick={() => setTime(at)}>
              {strip[i] ? <img src={strip[i]} alt="" /> : "…"}
            </button>
          ))}
        </div>
      </section>
      <aside className="inspector">
        <h2>Thumbnail</h2>
        <label className="field">
          Judul
          <textarea rows={2} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="slider">
          <span><span>Ukuran judul</span><span>{size}</span></span>
          <input type="range" aria-label="Ukuran judul" min={24} max={140} value={size} onChange={(e) => setSize(+e.target.value)} />
        </label>
        <label className="slider">
          <span><span>Tinggi judul</span><span>{Math.round(y * 100)}%</span></span>
          <input type="range" aria-label="Tinggi judul" min={-50} max={50} value={Math.round(y * 100)}
            onChange={(e) => setY(+e.target.value / 100)} />
        </label>
        <label className="field">
          Rasio
          <select value={ratio} onChange={(e) => setRatio(e.target.value as Ratio)}>
            <option>9:16</option>
            <option>16:9</option>
          </select>
        </label>
        <label className="field">
          Tambah aset
          <select value={extra} onChange={(e) => setExtra(e.target.value)}>
            <option value="">Tidak ada</option>
            {assets.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.params.ratio})</option>)}
            {images.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <label className="field">
          Format
          <select value={format} onChange={(e) => setFormat(e.target.value as "png" | "jpg")}>
            <option value="png">PNG</option>
            <option value="jpg">JPG</option>
          </select>
        </label>
        <div className="spacer" />
        {saved && (
          <>
            <span className="muted">Tersimpan: {saved}</span>
            <button onClick={() => api.revealFile(saved).catch(fail)}>Buka folder</button>
          </>
        )}
        <button className="primary" disabled={!frame} onClick={() => save().catch(fail)}>Simpan thumbnail</button>
      </aside>
    </>
  );
}
