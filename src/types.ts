export type Ratio = "9:16" | "16:9";
/** Hanya dua jenis baris; jenis isinya menempel di klip. */
export type TrackKind = "visual" | "audio";

export type MediaKind = "video" | "image" | "audio";

export interface TextStyle {
  content: string;
  font: string;
  /** Tinggi huruf: size/500 dari sisi pendek bingkai. */
  size: number;
  color: string;
  bold: boolean;
  shadow: boolean;
  background: boolean;
  backgroundColor: string;
}

export interface Word {
  text: string;
  start: number;
  end: number;
}

/** Hasil text to speech sebuah bagian naskah. */
export interface VoiceAudio {
  path: string;
  duration: number;
  words: Word[];
  /** Teks, suara, dan kecepatan saat dibuat; untuk tahu apakah perlu dibuat ulang. */
  text: string;
  voiceId: string;
  speed: number;
}

export interface VoicePart {
  id: string;
  text: string;
  audio?: VoiceAudio;
}

export interface CaptionStyle {
  font: string;
  size: number;
  color: string;
  bold: boolean;
  background: boolean;
  backgroundColor: string;
  /** Geseran dari tengah bingkai, sebagai pecahan tinggi. */
  y: number;
  /** Warnai kata yang sedang diucapkan (caption yang punya waktu per kata). */
  highlight: boolean;
  highlightColor: string;
  /** Tempel ke video saat ekspor. */
  burnIn: boolean;
}

export interface Media {
  /** Video tembus pandang (aset). */
  alpha?: boolean;
  id: string;
  kind: MediaKind;
  name: string;
  path: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  needsProxy: boolean;
  heavy: boolean;
  /** Berubah saat file dihubungkan ulang, supaya cache lama tidak dipakai. */
  rev?: number;
}

/** Potongan tiap sisi sebagai pecahan 0..1 dari gambar yang sudah diputar/dibalik. */
export interface Crop {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Adjust {
  brightness: number;
  contrast: number;
  saturation: number;
}

export interface ClipProps {
  volume: number; // 1 = 100%
  muted: boolean;
  fadeIn: number; // detik
  fadeOut: number;
  zoom: number; // 1 = pas di dalam bingkai
  x: number; // geser, pecahan lebar bingkai
  y: number;
  rotate: 0 | 90 | 180 | 270;
  flip: boolean;
  crop: Crop;
  /** Cross dissolve dari klip video sebelumnya, detik; 0 atau kosong = potongan biasa. */
  dissolve?: number;
  /** Hanya diisi saat merender satu frame (thumbnail). */
  mix?: { from: Clip; length: number; offset: number };
  background: "color" | "blur";
  color: string; // #rrggbb
  /** Menu Advance: -100..100, 0 = asli. */
  adjust?: Adjust;
  /** Kotak blur (tanpa media): lebar dan tinggi, pecahan bingkai. */
  blurBox?: { width: number; height: number };
  /** Musik mengecil saat ada suara bicara. */
  duck: boolean;
  /** Hanya untuk klip teks (tanpa media). */
  text?: TextStyle;
  /** Hanya untuk klip di track caption; gayanya satu untuk semua (Doc.captionStyle). */
  caption?: string;
  /** Waktu tiap kata caption, detik dari awal klip; hanya dari auto caption. */
  words?: Word[];
  /** Bagian naskah asal klip voice over atau captionnya. */
  part?: string;
  /** Media sebelum suaranya dibersihkan. */
  originalId?: string;
  /** Klip suara yang bukan bicara: musik atau efek. */
  role?: "music" | "sfx";
  /** Gambar dan suara dari satu video berbagi id ini; diedit bersama. */
  link?: string;
}

export interface Clip extends ClipProps {
  id: string;
  mediaId: string;
  /** Posisi di timeline (detik). */
  start: number;
  /** Titik awal di file asli (detik). */
  in: number;
  /** Lama di timeline (detik). Panjang yang dipakai dari file = duration * speed. */
  duration: number;
  speed: number;
  /** Gambar diam (freeze frame, gambar, teks): panjangnya bebas dan tanpa suara. */
  freeze: boolean;
}

export interface Track {
  id: string;
  kind: TrackKind;
  /** Baris gambar utama: klipnya selalu merapat. */
  main?: boolean;
  hidden: boolean;
  muted: boolean;
  locked: boolean;
  clips: Clip[];
}

/** Bagian project yang bisa di-undo. */
export interface Doc {
  ratio: Ratio;
  media: Media[];
  tracks: Track[];
  captionStyle: CaptionStyle;
  /** Naskah voice over, per bagian. */
  voice: VoicePart[];
}

/** File turunan yang bisa dibuat ulang, di luar undo/redo. */
export interface Cache {
  thumb?: string;
  proxy?: string;
}

export interface Project {
  version: 2;
  name: string;
  ratio: Ratio;
  updatedAt: number;
  doc: Doc;
  cache: Record<string, Cache>;
  /** Tombol auto caption di halaman edit; bawaannya mati. */
  autoCaption?: boolean;
  /** Bagian audio yang sudah didengarkan (lihat captionAuto.ts). */
  heard?: Record<string, [number, number][]>;
}

export interface Settings {
  projectsDir: string;
  libraryDir: string;
  modelsDir: string;
  useProxy: boolean;
  defaultRatio: Ratio;
  gridSize: number;
  outputDir: string;
  mcpEnabled: boolean;
}

export interface ProjectSummary {
  dir: string;
  name: string;
  ratio: Ratio;
  updatedAt: number;
  duration: number;
  thumb: string | null;
  missing: number;
}

export interface Session {
  dir: string;
  name: string;
}
