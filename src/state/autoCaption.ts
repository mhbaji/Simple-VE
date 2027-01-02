import { ask } from "./confirm";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { api } from "../api";
import { speechClips } from "../ducking";
import { SAMPLE_RATE } from "../render";
import type { AudioPiece } from "../render";
import { groupWords } from "../transcript";
import type { Doc } from "../types";
import { captionClips } from "./captions";
import { docDuration } from "./commands";
import { useStore } from "./store";

/** Suara yang akan didengarkan: semua klip berisi suara kecuali musik dan efek. */
function speechPieces(doc: Doc): AudioPiece[] {
  return speechClips(doc).map(({ clip, media }) => ({
    path: media.path,
    from: clip.in,
    length: clip.duration * clip.speed,
    speed: clip.speed,
    volume: 1,
    hasAudio: true,
    fadeIn: 0,
    fadeOut: 0,
    delay: Math.round(clip.start * SAMPLE_RATE),
    samples: Math.round(clip.duration * SAMPLE_RATE),
    duck: false,
  }));
}

interface State {
  /** 0..1 selama berjalan; null jika tidak. */
  progress: number | null;
  start: () => Promise<void>;
  cancel: () => Promise<void>;
}

export const useAutoCaption = create<State>((set, get) => ({
  progress: null,

  start: async () => {
    const { open, settings } = useStore.getState();
    if (!open || !settings || get().progress !== null) return;
    const { doc } = open.history;
    const pieces = speechPieces(doc);
    const existing = captionClips(doc).length;
    if (pieces.length && existing && !(await ask(`Ganti ${existing} baris caption yang ada?`))) return;

    set({ progress: 0 });
    const stop = await listen<number>("stt-progress", (e) => set({ progress: e.payload }));
    try {
      const samples = Math.round(docDuration(doc) * SAMPLE_RATE);
      const words = await api.transcribe(pieces, samples, settings.modelsDir);
      const now = useStore.getState().open;
      if (now?.dir !== open.dir) return;
      // Waktu kata mengacu ke susunan saat tombol ditekan.
      if (JSON.stringify(speechPieces(now.history.doc)) !== JSON.stringify(pieces)) {
        return useStore.getState().fail("Timeline berubah saat diproses. Jalankan auto caption lagi.");
      }
      const items = groupWords(words).map((line) => ({ ...line, id: crypto.randomUUID() }));
      if (!items.length) return useStore.getState().fail("Tidak ada ucapan yang terdengar.");
      useStore.getState().dispatch({ type: "addCaptions", items, replace: true });
    } catch (e) {
      if (String(e) !== "Dibatalkan") throw e;
    } finally {
      stop();
      set({ progress: null });
    }
  },

  cancel: () => api.cancelTranscribe(),
}));
