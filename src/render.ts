// Hitungan gambar dan waktu yang dipakai bersama oleh preview dan ekspor,
// supaya hasil ekspor sama dengan yang terlihat.
import type { Clip, Crop, Doc, Media, Ratio } from "./types.ts";

export interface Placement {
  /** Posisi dan ukuran gambar (setelah crop) di dalam bingkai. */
  left: number;
  top: number;
  width: number;
  height: number;
}

export function frameSize(ratio: Ratio, resolution: 720 | 1080) {
  const long = resolution === 720 ? 1280 : 1920;
  return ratio === "9:16" ? { width: resolution, height: long } : { width: long, height: resolution };
}

/** Ukuran sumber setelah diputar. */
export function rotatedSize(media: Media, rotate: number) {
  return rotate % 180 ? { width: media.height, height: media.width } : { width: media.width, height: media.height };
}

export function place(frame: { width: number; height: number }, media: Media, clip: Clip): Placement {
  const source = rotatedSize(media, clip.rotate);
  const cw = source.width * (1 - clip.crop.left - clip.crop.right);
  const ch = source.height * (1 - clip.crop.top - clip.crop.bottom);
  const scale = Math.min(frame.width / cw, frame.height / ch) * clip.zoom;
  const width = cw * scale;
  const height = ch * scale;
  return {
    left: (frame.width - width) / 2 + clip.x * frame.width,
    top: (frame.height - height) / 2 + clip.y * frame.height,
    width,
    height,
  };
}

/** Kekuatan gambar dan suara (0..1) karena fade, pada posisi `offset` di dalam klip. */
export function fadeLevel(clip: Clip, offset: number): number {
  const fadeIn = clip.fadeIn > 0 ? offset / clip.fadeIn : 1;
  const fadeOut = clip.fadeOut > 0 ? (clip.duration - offset) / clip.fadeOut : 1;
  return Math.max(0, Math.min(1, fadeIn, fadeOut));
}

export const QUALITY = {
  hemat: { label: "Hemat", kbps: { 720: 2000, 1080: 4000 } },
  standar: { label: "Standar", kbps: { 720: 4000, 1080: 8000 } },
  tinggi: { label: "Tinggi", kbps: { 720: 7000, 1080: 14000 } },
} as const;

export const AUDIO_KBPS = 192;
export const SAMPLE_RATE = 48000;

export const estimateBytes = (seconds: number, videoKbps: number) =>
  ((videoKbps + AUDIO_KBPS) * 1000 * seconds) / 8;

export interface ExportOptions {
  resolution: 720 | 1080;
  fps: number;
  quality: keyof typeof QUALITY;
  encoder: "nvenc" | "cpu";
  output: string;
}

export interface Piece {
  path: string;
  /** Titik awal dan panjang yang dibaca dari file sumber (detik). */
  from: number;
  length: number;
  speed: number;
  volume: number; // 0 = senyap
  hasAudio: boolean;
  fadeIn: number;
  fadeOut: number;
}

export interface Segment extends Piece {
  frames: number;
  freeze: boolean;
  rotate: number;
  flip: boolean;
  crop: Crop;
  /** Ukuran dan posisi gambar di bingkai hasil (piksel). */
  width: number;
  height: number;
  x: number;
  y: number;
  blur: boolean;
  color: string;
}

export interface AudioPiece extends Piece {
  /** Posisi di hasil (sampel 48 kHz). */
  delay: number;
  samples: number;
}

export interface RenderPlan {
  output: string;
  encoder: "nvenc" | "cpu";
  videoKbps: number;
  audioKbps: number;
  fps: number;
  width: number;
  height: number;
  frames: number;
  /** `blank` = bagian hitam tanpa suara. */
  segments: (Segment | { frames: number; blank: true })[];
  audio: AudioPiece[];
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

export function buildPlan(doc: Doc, options: ExportOptions): RenderPlan {
  const { fps } = options;
  const frame = frameSize(doc.ratio, options.resolution);
  // Batas tiap klip dibulatkan dari posisi kumulatif supaya selisih tidak menumpuk.
  const at = (seconds: number) => Math.round(seconds * fps);
  const media = (id: string) => doc.media.find((m) => m.id === id)!;
  const video = doc.tracks.find((t) => t.kind === "video")!;

  const piece = (clip: Clip, silent: boolean): Piece => {
    const source = media(clip.mediaId);
    return {
      path: source.path,
      from: clip.in,
      length: clip.freeze ? 1 : clip.duration * clip.speed,
      speed: clip.speed,
      volume: silent || clip.muted || clip.freeze ? 0 : clip.volume,
      hasAudio: source.hasAudio,
      fadeIn: Math.min(clip.fadeIn, clip.duration),
      fadeOut: Math.min(clip.fadeOut, clip.duration),
    };
  };

  const segments: RenderPlan["segments"] = [];
  for (const clip of video.clips) {
    const frames = at(clip.start + clip.duration) - at(clip.start);
    if (frames <= 0) continue;
    // Track disembunyikan: gambar hitam, tetapi suaranya tetap ikut kecuali dibisukan.
    if (video.hidden && video.muted) {
      segments.push({ frames, blank: true });
      continue;
    }
    const p = place(frame, media(clip.mediaId), clip);
    segments.push({
      ...piece(clip, video.muted),
      frames,
      freeze: clip.freeze,
      rotate: clip.rotate,
      flip: clip.flip,
      crop: clip.crop,
      width: even(p.width),
      height: even(p.height),
      x: Math.round(p.left),
      y: Math.round(p.top),
      blur: !video.hidden && clip.background === "blur",
      color: video.hidden ? "#000000" : clip.color,
      ...(video.hidden ? { x: frame.width, y: frame.height } : {}),
    });
  }

  const audio: AudioPiece[] = doc.tracks
    .filter((t) => t.kind !== "video" && !t.muted)
    .flatMap((t) => t.clips)
    .map((clip) => ({
      ...piece(clip, false),
      delay: Math.round(clip.start * SAMPLE_RATE),
      samples: Math.round(clip.duration * SAMPLE_RATE),
    }))
    .filter((p) => p.hasAudio && p.volume > 0);

  const videoFrames = segments.reduce((sum, s) => sum + s.frames, 0);
  const total = Math.max(videoFrames, ...audio.map((a) => Math.ceil(((a.delay + a.samples) / SAMPLE_RATE) * fps)));
  if (total > videoFrames) segments.push({ frames: total - videoFrames, blank: true });

  return {
    output: options.output,
    encoder: options.encoder,
    videoKbps: QUALITY[options.quality].kbps[options.resolution],
    audioKbps: AUDIO_KBPS,
    fps,
    ...frame,
    frames: total,
    segments,
    audio,
  };
}
