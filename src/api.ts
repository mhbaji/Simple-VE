import type { AudioPiece } from "./render";
import type { Word } from "./types";
import { invoke } from "@tauri-apps/api/core";
import type { RenderPlan } from "./render";
import type { Media, Project, ProjectSummary, Session, Settings } from "./types";

export const api = {
  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings) => invoke<void>("save_settings", { settings }),
  listProjects: () => invoke<ProjectSummary[]>("list_projects"),
  loadProject: (dir: string) => invoke<Project>("load_project", { dir }),
  saveProject: (dir: string, project: Project) => invoke<void>("save_project", { dir, project }),
  getSession: () => invoke<Session | null>("get_session"),
  setSession: (session: Session | null) => invoke<void>("set_session", { session }),
  allowFiles: (paths: string[]) => invoke<string[]>("allow_files", { paths }),
  probeMedia: (path: string) => invoke<Omit<Media, "id">>("probe_media", { path }),
  makeThumbnail: (dir: string, mediaId: string, path: string, duration: number) =>
    invoke<string>("make_thumbnail", { dir, mediaId, path, duration }),
  makeProxy: (dir: string, mediaId: string, path: string) =>
    invoke<string>("make_proxy", { dir, mediaId, path }),
  audioLevels: (path: string) => invoke<number[]>("audio_levels", { path }),
  readSrt: (path: string) => invoke<string>("read_srt", { path }),
  writeSrt: (path: string, content: string) => invoke<void>("write_srt", { path, content }),
  transcribe: (pieces: AudioPiece[], samples: number, modelDir: string) =>
    invoke<Word[]>("transcribe", { pieces, samples, modelDir }),
  cancelTranscribe: () => invoke<void>("cancel_transcribe"),
  startExport: (plan: RenderPlan) => invoke<{ size: number; encoder: string }>("start_export", { plan }),
  cancelExport: () => invoke<void>("cancel_export"),
  fileExists: (path: string) => invoke<boolean>("file_exists", { path }),
  revealFile: (path: string) => invoke<void>("reveal_file", { path }),
};
