export type Ratio = "9:16" | "16:9";
export type TrackKind = "overlay" | "video" | "caption" | "voiceover" | "music" | "sfx";

export interface Media {
  id: string;
  name: string;
  path: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  needsProxy: boolean;
  heavy: boolean;
}

export interface Clip {
  id: string;
  mediaId: string;
  /** Posisi di timeline (detik). */
  start: number;
  /** Titik awal di file asli (detik). */
  in: number;
  duration: number;
}

export interface Track {
  id: string;
  kind: TrackKind;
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
}

/** File turunan yang bisa dibuat ulang, di luar undo/redo. */
export interface Cache {
  thumb?: string;
  proxy?: string;
}

export interface Project {
  version: 1;
  name: string;
  ratio: Ratio;
  updatedAt: number;
  doc: Doc;
  cache: Record<string, Cache>;
}

export interface Settings {
  projectsDir: string;
  libraryDir: string;
  modelsDir: string;
  useProxy: boolean;
  defaultRatio: Ratio;
  gridSize: number;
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
