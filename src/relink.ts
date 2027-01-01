import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useStore } from "./state/store";
import type { Media } from "./types";

export async function pickRelink(media: Media) {
  const { relink, fail } = useStore.getState();
  try {
    const path = await openDialog({
      title: `Cari ${media.name}`,
      filters: [{ name: "Video", extensions: ["mp4", "mov", "webm"] }],
    });
    if (path) await relink(media.id, path);
  } catch (e) {
    fail(e);
  }
}
