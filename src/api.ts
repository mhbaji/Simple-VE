import type { AssetProps, TemplateId } from "../remotion/templates";
import type { AudioPiece } from "./render";
import type { Word } from "./types";

export interface Asset {
  id: string;
  name: string;
  template: TemplateId;
  params: AssetProps;
  file: string;
  poster: string;
  duration: number;
}

export interface Sound {
  id: string;
  name: string;
  kind: "musik" | "efek";
  file: string;
  duration: number;
  prompt: string;
}

export interface VoiceProfile {
  id: string;
  name: string;
  referenceText: string;
  reference: string;
}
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
  listVoices: (libraryDir: string) => invoke<VoiceProfile[]>("list_voices", { libraryDir }),
  createVoice: (libraryDir: string, modelDir: string, source: string, name: string) =>
    invoke<void>("create_voice", { libraryDir, modelDir, source, name }),
  deleteVoice: (libraryDir: string, id: string) => invoke<void>("delete_voice", { libraryDir, id }),
  speak: (libraryDir: string, modelDir: string, voiceId: string, texts: string[], speed: number) =>
    invoke<{ path?: string; duration?: number; words?: Word[]; error?: string }[]>("speak", {
      libraryDir, modelDir, voiceId, texts, speed,
    }),
  saveRecording: (libraryDir: string, data: number[]) => invoke<string>("save_recording", { libraryDir, data }),
  cleanAudio: (libraryDir: string, path: string) => invoke<string>("clean_audio", { libraryDir, path }),
  listAssets: (libraryDir: string) => invoke<Asset[]>("list_assets", { libraryDir }),
  renameAsset: (libraryDir: string, id: string, name: string) => invoke<void>("rename_asset", { libraryDir, id, name }),
  deleteAsset: (libraryDir: string, id: string) => invoke<void>("delete_asset", { libraryDir, id }),
  renderAsset: (args: { libraryDir: string; id: string | null; name: string; template: string; params: AssetProps; alpha: boolean }) =>
    invoke<Asset>("render_asset", args),
  listSounds: (libraryDir: string) => invoke<Sound[]>("list_sounds", { libraryDir }),
  addSound: (args: { libraryDir: string; source: string; name: string; kind: Sound["kind"]; duration: number; prompt: string }) =>
    invoke<void>("add_sound", args),
  renameSound: (libraryDir: string, id: string, name: string) => invoke<void>("rename_sound", { libraryDir, id, name }),
  deleteSound: (libraryDir: string, id: string) => invoke<void>("delete_sound", { libraryDir, id }),
  generateSfx: (libraryDir: string, modelDir: string, prompt: string, seconds: number) =>
    invoke<{ path: string; duration: number }[]>("generate_sfx", { libraryDir, modelDir, prompt, seconds }),
  renderFrame: (plan: RenderPlan) => invoke<string>("render_frame", { plan }),
  writeImage: (path: string, data: string) => invoke<void>("write_image", { path, data }),
  mcpSet: (enabled: boolean) => invoke<void>("mcp_set", { enabled }),
  mcpReply: (id: number, reply: string) => invoke<void>("mcp_reply", { id, reply }),
  mcpBridgePath: () => invoke<string>("mcp_bridge_path"),
  startExport: (plan: RenderPlan) => invoke<{ size: number; encoder: string }>("start_export", { plan }),
  cancelExport: () => invoke<void>("cancel_export"),
  fileExists: (path: string) => invoke<boolean>("file_exists", { path }),
  revealFile: (path: string) => invoke<void>("reveal_file", { path }),
  closePreview: () => invoke<void>("close_preview"),
};
