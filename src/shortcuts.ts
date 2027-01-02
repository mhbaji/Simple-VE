import { useEffect } from "react";
import { useConfirm } from "./state/confirm";
import { useExport } from "./state/export";
import { useStore } from "./state/store";

export const SHORTCUTS: [string, string][] = [
  ["Putar / jeda", "Spasi"],
  ["Split", "S"],
  ["Hapus", "Delete"],
  ["Salin / tempel", "Ctrl+C / Ctrl+V"],
  ["Duplikat", "Ctrl+D"],
  ["Undo", "Ctrl+Z"],
  ["Redo", "Ctrl+Y"],
  ["Simpan", "Ctrl+S"],
  ["Zoom timeline", "+ / -"],
  ["Mundur / maju 1 frame", "← / →"],
  ["Pilih banyak klip", "Ctrl+klik"],
];

/** `extra`: jendela preview yang dilepas, supaya pintasan juga jalan di sana. */
export function useShortcuts(extra?: Window) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const input = target.closest("input, select, textarea") as HTMLInputElement | null;
      // Di kolom teks, tombol dipakai untuk mengetik.
      if (input && !["range", "checkbox", "color"].includes(input.type)) return;
      if (useExport.getState().visible || useConfirm.getState().message !== null) return;
      const s = useStore.getState();
      const key = e.key.toLowerCase();
      const arrows = key === "arrowleft" || key === "arrowright";
      if (arrows && input) return;

      let action: (() => void) | undefined;
      if (e.ctrlKey || e.metaKey) {
        action = {
          z: e.shiftKey ? s.redo : s.undo,
          y: s.redo,
          s: () => void s.saveNow(),
          c: s.copySelected,
          v: s.paste,
          d: s.duplicateSelected,
        }[key];
      } else {
        action = {
          " ": s.togglePlay,
          s: s.splitAtPlayhead,
          delete: s.removeSelected,
          backspace: s.removeSelected,
          "+": () => useStore.setState({ zoom: Math.min(100, s.zoom * 1.25) }),
          "=": () => useStore.setState({ zoom: Math.min(100, s.zoom * 1.25) }),
          "-": () => useStore.setState({ zoom: Math.max(1, s.zoom / 1.25) }),
          arrowleft: () => s.seek(s.time - 1 / 30),
          arrowright: () => s.seek(s.time + 1 / 30),
        }[key];
      }
      if (!action) return;
      e.preventDefault();
      // Supaya Spasi tidak ikut menekan tombol yang sedang fokus.
      if (target.tagName === "BUTTON") target.blur();
      action();
    };
    const windows = extra ? [window, extra] : [window];
    windows.forEach((w) => w.addEventListener("keydown", onKey));
    return () => windows.forEach((w) => w.removeEventListener("keydown", onKey));
  }, [extra]);
}
