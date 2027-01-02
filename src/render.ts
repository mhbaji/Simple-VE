// Hitungan gambar dan waktu yang dipakai bersama oleh preview dan ekspor,
// supaya hasil ekspor sama dengan yang terlihat.
import { activeCaption, captionClips, highlightWord } from "./state/captions.ts";
import { docDuration } from "./state/commands.ts";
import type { Adjust, CaptionStyle, Clip, Crop, Doc, Media, Ratio, TextStyle } from "./types.ts";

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

/** Pengali kecerahan, kontras, saturasi; undefined jika tidak ada perubahan. */
export function adjustFactors(a: Adjust | undefined): [number, number, number] | undefined {
  if (!a || (!a.brightness && !a.contrast && !a.saturation)) return undefined;
  return [1 + a.brightness / 100, 1 + a.contrast / 100, 1 + a.saturation / 100];
}

/** Filter preview; ekspor memakai rumus yang sama (lihat `adjust_filter` di export.rs). */
export function cssFilter(a: Adjust | undefined): string | undefined {
  const f = adjustFactors(a);
  return f && `brightness(${f[0]}) contrast(${f[1]}) saturate(${f[2]})`;
}

/** Kekuatan blur (simpangan baku, piksel) untuk bingkai seukuran ini. */
export const blurSigma = (frame: { width: number; height: number }) => Math.min(frame.width, frame.height) * 0.03;

/** Kekuatan gambar dan suara (0..1) karena fade, pada posisi `offset` di dalam klip. */
export function fadeLevel(clip: Clip, offset: number): number {
  const fadeIn = clip.fadeIn > 0 ? offset / clip.fadeIn : 1;
  const fadeOut = clip.fadeOut > 0 ? (clip.duration - offset) / clip.fadeOut : 1;
  return Math.max(0, Math.min(1, fadeIn, fadeOut));
}

/**
 * Cross dissolve di awal klip video ke-`index`: klip sebelumnya dilanjutkan di bawah
 * klip ini (frame terakhirnya ditahan jika sumbernya habis), tanpa menggeser timeline.
 * Fade di sambungan yang sama didahulukan, karena keduanya tidak bisa digabung.
 */
export function transition(doc: Doc, clips: Clip[], index: number): NonNullable<Clip["mix"]> | null {
  const clip = clips[index];
  if (clip?.mix) return clip.mix;
  const prev = clips[index - 1];
  if (!clip?.dissolve || !prev || clip.fadeIn > 0 || prev.fadeOut > 0) return null;
  const source = doc.media.find((m) => m.id === prev.mediaId)!;
  const next = prev.freeze ? prev.in : Math.max(0, Math.min(prev.in + prev.duration * prev.speed, source.duration - 0.1));
  const from: Clip = { ...prev, start: clip.start, in: next, fadeIn: 0, fadeOut: 0, muted: true, dissolve: 0 };
  return { from, length: Math.min(clip.dissolve, clip.duration), offset: 0 };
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
  adjust?: [number, number, number];
  /** Cross dissolve: gambar klip sebelumnya di bawah; `frames` lama, `offset` yang sudah lewat. */
  mix?: { tail: Segment; frames: number; offset: number };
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
  adjust?: [number, number, number];
  /** Kotak blur atas gambar di bawahnya; tanpa file. */
  blur?: boolean;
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

/** Caption di baris yang tidak disembunyikan, terurut waktu. */
export const shownCaptions = (doc: Doc): Clip[] => {
  const hidden = new Set(doc.tracks.filter((t) => t.hidden).flatMap((t) => t.clips.map((c) => c.id)));
  return captionClips(doc).filter((c) => !hidden.has(c.id));
};

/** Urutan tumpuk: gambar dan B-roll, lalu kotak blur, teks selalu di atas. */
export const layerOrder = (clips: Clip[]): Clip[] => [
  ...clips.filter((c) => !c.text && !c.blurBox),
  ...clips.filter((c) => c.blurBox),
  ...clips.filter((c) => c.text),
];

/** Isi baris gambar di atas baris utama, dari yang paling bawah; caption digambar terpisah. */
export const overlayClips = (doc: Doc): Clip[] =>
  doc.tracks
    .filter((t) => t.kind === "visual" && !t.main && !t.hidden)
    .reverse()
    .flatMap((t) => layerOrder(t.clips.filter((c) => c.caption === undefined)));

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
  const video = doc.tracks.find((t) => t.main)!;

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

  /** Satu klip video sebagai potongan gambar penuh sepanjang `frames`. */
  const segment = (clip: Clip, frames: number): Segment => {
    const p = place(frame, media(clip.mediaId), clip);
    return {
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
      adjust: adjustFactors(clip.adjust),
      ...(video.hidden ? { x: frame.width, y: frame.height } : {}),
    };
  };

  const segments: RenderPlan["segments"] = [];
  video.clips.forEach((clip, index) => {
    const frames = at(clip.start + clip.duration) - at(clip.start);
    if (frames <= 0) return;
    // Track disembunyikan: gambar hitam, tetapi suaranya tetap ikut kecuali dibisukan.
    if (video.hidden && video.muted) {
      segments.push({ frames, blank: true });
      return;
    }
    const out = segment(clip, frames);
    const t = video.hidden ? null : transition(doc, video.clips, index);
    if (t && at(t.length) > 0) {
      const tail = segment(t.from, frames);
      tail.length = t.from.freeze ? 1 : t.length * t.from.speed;
      tail.volume = 0;
      out.mix = { tail, frames: at(t.length), offset: at(t.offset) };
    }
    segments.push(out);
  });

  const end = docDuration(doc);
  // Suara dari semua baris. Baris utama sudah ikut di potongan videonya.
  const audio: AudioPiece[] = doc.tracks
    .filter((t) => !t.main && !t.muted)
    .flatMap((t) => t.clips.map((c) => (c.role === "music" ? clipToEnd(c, end) : c)))
    .filter((clip) => !clip.text && !clip.blurBox && clip.caption === undefined && clip.duration > 0)
    .map((clip) => ({
      ...piece(clip, false),
      delay: Math.round(clip.start * SAMPLE_RATE),
      samples: Math.round(clip.duration * SAMPLE_RATE),
      duck: clip.role === "music" && clip.duck,
    }))
    .filter((p) => p.hasAudio && p.volume > 0);

  const layers: Layer[] = overlayClips(doc).flatMap((clip): Layer[] => {
        const start = at(clip.start);
        const frames = at(clip.start + clip.duration) - start;
        if (frames <= 0) return [];
        const base = {
          start,
          frames,
          path: "",
          png: "",
          still: clip.freeze,
          alpha: !!media(clip.mediaId)?.alpha,
          adjust: adjustFactors(clip.adjust),
          from: clip.in,
          speed: clip.speed,
          rotate: clip.rotate,
          flip: clip.flip,
          crop: clip.crop,
          fadeIn: Math.min(clip.fadeIn, clip.duration),
          fadeOut: Math.min(clip.fadeOut, clip.duration),
        };
        if (clip.blurBox) {
          // Dipotong ke dalam bingkai dan dibulatkan genap, seperti yang diminta filter crop.
          const w = clip.blurBox.width * frame.width;
          const h = clip.blurBox.height * frame.height;
          const snap = (v: number, max: number) => Math.round(Math.max(0, Math.min(v, max)) / 2) * 2;
          const left = (frame.width - w) / 2 + clip.x * frame.width;
          const top = (frame.height - h) / 2 + clip.y * frame.height;
          const [x, y] = [snap(left, frame.width), snap(top, frame.height)];
          const width = snap(left + w, frame.width) - x;
          const height = snap(top + h, frame.height) - y;
          if (width < 2 || height < 2) return [];
          return [{ ...base, blur: true, width, height, x, y }];
        }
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

  const shown = shownCaptions(doc);
  let captions: Captions = { images: [], top: 0, sequence: [] };
  if (extra.captions && doc.captionStyle.burnIn && shown.length) {
    // Batas dalam frame, dengan aturan "caption aktif" dan "kata aktif" yang sama seperti preview.
    const framed = shown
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
