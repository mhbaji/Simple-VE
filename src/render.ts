// Hitungan gambar dan waktu yang dipakai bersama oleh preview dan ekspor,
// supaya hasil ekspor sama dengan yang terlihat.
import { activeCaption, captionClips, highlightWord } from "./state/captions.ts";
import { docDuration } from "./state/commands.ts";
import type { CaptionStyle, Clip, Crop, Doc, Media, Ratio, TextStyle } from "./types.ts";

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

/** Gambar, B-roll, atau teks di atas video utama. */
export interface Layer {
  /** Posisi dan lama di hasil (frame). */
  start: number;
  frames: number;
  /** Salah satu: file sumber, atau PNG (base64) untuk teks. */
  path: string;
  png: string;
  still: boolean;
  alpha: boolean;
  from: number;
  speed: number;
  rotate: number;
  flip: boolean;
  crop: Crop;
  width: number;
  height: number;
  x: number;
  y: number;
  fadeIn: number;
  fadeOut: number;
}

/** Semua caption sebagai satu deretan gambar sepanjang video. */
export interface Captions {
  /** PNG base64 selebar bingkai; yang pertama kosong. */
  images: string[];
  top: number;
  sequence: { image: number; frames: number }[];
}

export type CaptionRenderer = (
  items: { text: string; word: number }[],
  style: CaptionStyle,
  frame: { width: number; height: number },
) => { images: string[]; top: number };

export interface AudioPiece extends Piece {
  duck: boolean;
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
  layers: Layer[];
  /** [detik, penguatan] untuk musik yang mengecil. */
  envelope: [number, number][];
  captions: Captions;
}

/** Gambar teks (PNG base64) dan posisinya di bingkai. */
export type TextRenderer = (
  style: TextStyle,
  frame: { width: number; height: number },
  x: number,
  y: number,
) => { png: string; left: number; top: number; width: number; height: number };

/** Klip musik dipotong di akhir video, sehingga fade keluarnya terjadi di sana. */
export const clipToEnd = (clip: Clip, end: number): Clip => ({
  ...clip,
  duration: Math.max(0, Math.min(clip.duration, end - clip.start)),
});

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Urutan tumpuk: gambar dan B-roll di bawah, teks selalu di atas. */
export const layerOrder = (clips: Clip[]): Clip[] => [...clips.filter((c) => !c.text), ...clips.filter((c) => c.text)];

export function buildPlan(
  doc: Doc,
  options: ExportOptions,
  extra: { envelope?: [number, number][]; text?: TextRenderer; captions?: CaptionRenderer } = {},
): RenderPlan {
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

  const end = docDuration(doc);
  const audio: AudioPiece[] = doc.tracks
    .filter((t) => t.kind !== "video" && !t.muted)
    .flatMap((t) => t.clips.map((c) => ({ kind: t.kind, clip: t.kind === "music" ? clipToEnd(c, end) : c })))
    .filter(({ clip }) => !clip.text && clip.caption === undefined && clip.duration > 0)
    .map(({ kind, clip }) => ({
      ...piece(clip, false),
      delay: Math.round(clip.start * SAMPLE_RATE),
      samples: Math.round(clip.duration * SAMPLE_RATE),
      duck: kind === "music" && clip.duck,
    }))
    .filter((p) => p.hasAudio && p.volume > 0);

  const overlay = doc.tracks.find((t) => t.kind === "overlay")!;
  const layers: Layer[] = overlay.hidden
    ? []
    : layerOrder(overlay.clips).flatMap((clip): Layer[] => {
        const start = at(clip.start);
        const frames = at(clip.start + clip.duration) - start;
        if (frames <= 0) return [];
        const base = {
          start,
          frames,
          path: "",
          png: "",
          still: clip.freeze,
          alpha: !clip.text && !!media(clip.mediaId)?.alpha,
          from: clip.in,
          speed: clip.speed,
          rotate: clip.rotate,
          flip: clip.flip,
          crop: clip.crop,
          fadeIn: Math.min(clip.fadeIn, clip.duration),
          fadeOut: Math.min(clip.fadeOut, clip.duration),
        };
        if (clip.text) {
          if (!extra.text) return [];
          const t = extra.text(clip.text, frame, clip.x, clip.y);
          return [{
            ...base,
            png: t.png,
            rotate: 0,
            flip: false,
            crop: { left: 0, top: 0, right: 0, bottom: 0 },
            width: t.width,
            height: t.height,
            x: Math.round(t.left),
            y: Math.round(t.top),
          }];
        }
        const source = media(clip.mediaId);
        const p = place(frame, source, clip);
        return [{
          ...base,
          path: source.path,
          width: even(p.width),
          height: even(p.height),
          x: Math.round(p.left),
          y: Math.round(p.top),
        }];
      });

  const videoFrames = segments.reduce((sum, s) => sum + s.frames, 0);
  const total = Math.max(videoFrames, at(end));
  if (total > videoFrames) segments.push({ frames: total - videoFrames, blank: true });

  const captionTrack = doc.tracks.find((t) => t.kind === "caption")!;
  let captions: Captions = { images: [], top: 0, sequence: [] };
  if (extra.captions && doc.captionStyle.burnIn && !captionTrack.hidden) {
    // Batas dalam frame, dengan aturan "caption aktif" dan "kata aktif" yang sama seperti preview.
    const framed = captionClips(doc)
      .filter((c) => c.caption?.trim())
      .map((c) => {
        const start = at(c.start);
        const duration = at(c.start + c.duration) - start;
        const words = doc.captionStyle.highlight ? c.words : undefined;
        return { ...c, start, duration, words, source: c };
      })
      .filter((c) => c.start < total && c.duration > 0);
    const wordAt = (c: (typeof framed)[number], frame: number) =>
      c.words ? highlightWord(c.source, frame / options.fps - c.source.start) : -1;
    // Titik pergantian: awal, akhir, dan tiap kata mulai diucapkan.
    const changes = framed.flatMap((c) => [
      c.start,
      c.start + c.duration,
      ...(c.words ? Array.from({ length: c.duration }, (_, i) => c.start + i)
        .filter((f) => f > c.start && wordAt(c, f) !== wordAt(c, f - 1)) : []),
    ]);
    const edges = [...new Set([0, total, ...changes.map((f) => Math.min(total, f))])].sort((a, b) => a - b);
    const items: { text: string; word: number }[] = [];
    const known = new Map<string, number>();
    const sequence: Captions["sequence"] = [];
    for (let i = 0; i + 1 < edges.length; i++) {
      const active = activeCaption(framed, edges[i]);
      let image = 0;
      if (active) {
        const item = { text: active.caption!, word: wordAt(active, edges[i]) };
        const key = JSON.stringify(item);
        if (!known.has(key)) known.set(key, items.push(item));
        image = known.get(key)!;
      }
      const frames = edges[i + 1] - edges[i];
      const last = sequence.at(-1);
      if (last?.image === image) last.frames += frames;
      else sequence.push({ image, frames });
    }
    if (items.length) captions = { ...extra.captions(items, doc.captionStyle, frame), sequence };
  }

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
    layers,
    envelope: extra.envelope ?? [],
    captions,
  };
}
