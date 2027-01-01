import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useStore } from "./state/store";
import type { Media } from "./types";

export const EXTENSIONS = {
  video: ["mp4", "mov", "webm"],
  image: ["png", "jpg", "jpeg", "webp"],
  audio: ["mp3", "wav", "m4a", "aac", "flac", "ogg"],
};

export async function pickRelink(media: Media) {
  const { relink, fail } = useStore.getState();
  try {
    const path = await openDialog({
      title: `Cari ${media.name}`,
      filters: [{ name: "Media", extensions: EXTENSIONS[media.kind] }],
    });
    if (path) await relink(media.id, path);
  } catch (e) {
    fail(e);
  }
}
