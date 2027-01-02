import { ask } from "./confirm";
import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import { create } from "zustand";
import { api } from "../api";
import { addHeard, newLines, pendingParts, toSource } from "../captionAuto";
import type { Part } from "../captionAuto";
import { SAMPLE_RATE } from "../render";
import type { AudioPiece } from "../render";
import { groupWords } from "../transcript";
import { captionClips } from "./captions";
import { docDuration } from "./commands";
import { useExport } from "./export";
import { useStore } from "./store";
import { useVoice } from "./voice";

const pieceOf = (p: Part): AudioPiece => ({
  path: p.path,
  from: p.from,
  length: p.to - p.from,
  speed: p.speed,
  volume: 1,
  hasAudio: true,
  fadeIn: 0,
  fadeOut: 0,
  delay: Math.round(p.start * SAMPLE_RATE),
  samples: Math.round(((p.to - p.from) / p.speed) * SAMPLE_RATE),
  duck: false,
});

interface State {
  /** 0..1 selama berjalan; null jika tidak. */
  progress: number | null;
  /** Tombol di menu Caption: buat ulang semua caption. */
  start: () => Promise<void>;
  /** Auto caption menyala: caption hanya untuk audio yang belum didengarkan. */
  fill: () => Promise<void>;
  cancel: () => Promise<void>;
}

export const useAutoCaption = create<State>((set, get) => {
  /** Dengarkan beberapa bagian audio; null jika project sudah berganti. */
  const listenTo = async (parts: Part[]) => {
    const { open, settings } = useStore.getState();
    set({ progress: 0 });
    const stop = await listen<number>("stt-progress", (e) => set({ progress: e.payload }));
    try {
      const samples = Math.round(docDuration(open!.history.doc) * SAMPLE_RATE);
      const words = await api.transcribe(parts.map(pieceOf), samples, settings!.modelsDir);
      return useStore.getState().open?.dir === open!.dir ? words : null;
    } finally {
      stop();
      set({ progress: null });
    }
  };

  return {
    progress: null,

    start: async () => {
      const { open, settings } = useStore.getState();
      if (!open || !settings || get().progress !== null) return;
      const { doc } = open.history;
      const parts = pendingParts(doc, {});
      const existing = captionClips(doc).length;
      if (parts.length && existing && !(await ask(`Ganti ${existing} baris caption yang ada?`))) return;
      try {
        const words = await listenTo(parts);
        const now = useStore.getState().open;
        if (!words || !now) return;
        // Waktu kata mengacu ke susunan saat tombol ditekan.
        if (JSON.stringify(pendingParts(now.history.doc, {})) !== JSON.stringify(parts)) {
          return useStore.getState().fail("Timeline berubah saat diproses. Jalankan auto caption lagi.");
        }
        const items = groupWords(words).map((line) => ({ ...line, id: crypto.randomUUID() }));
        if (!items.length) return useStore.getState().fail("Tidak ada ucapan yang terdengar.");
        useStore.getState().setAuto({ heard: addHeard({}, parts) });
        useStore.getState().dispatch({ type: "addCaptions", items, replace: true });
      } catch (e) {
        if (String(e) !== "Dibatalkan") throw e;
      }
    },

    fill: async () => {
      const { open, settings } = useStore.getState();
      if (!open?.autoCaption || !settings || get().progress !== null) return;
      const parts = pendingParts(open.history.doc, open.heard);
      if (!parts.length) return;
      try {
        const words = await listenTo(parts);
        const now = useStore.getState().open;
        // Dimatikan selagi berjalan: hasilnya dibuang.
        if (!words || !now?.autoCaption) return;
        useStore.getState().setAuto({ heard: addHeard(now.heard, parts) });
        const items = newLines(now.history.doc, toSource(words, parts))
          .map((line) => ({ ...line, id: crypto.randomUUID() }));
        if (items.length) useStore.getState().dispatch({ type: "addCaptions", items, replace: false });
      } catch (e) {
        // Jangan diulang terus-menerus.
        useStore.getState().setAuto({ autoCaption: false });
        if (String(e) !== "Dibatalkan") useStore.getState().fail(`Auto caption dimatikan: ${e}`);
      }
    },

    cancel: () => api.cancelTranscribe(),
  };
});

/** Tunggu timeline tenang sebentar sebelum mendengarkan audio baru. */
const QUIET_MS = 1500;

export function useAutoCaptionWatcher() {
  const doc = useStore((s) => s.open?.history.doc);
  const on = useStore((s) => s.open?.autoCaption);
  const running = useAutoCaption((s) => s.progress !== null);
  const recording = useVoice((s) => !!s.recording);
  const rendering = useExport((s) => s.job?.status === "running");

  useEffect(() => {
    // Perekaman dan render didahulukan.
    if (!on || running || recording || rendering) return;
    const timer = window.setTimeout(() => void useAutoCaption.getState().fill(), QUIET_MS);
    return () => window.clearTimeout(timer);
  }, [doc, on, running, recording, rendering]);
}
