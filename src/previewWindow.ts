// Jendela kedua untuk preview. Isinya digambar oleh jendela utama (React portal),
// jadi posisi putar, timeline, dan suaranya tidak perlu disamakan.
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { useStore } from "./state/store";

export interface PreviewWindow {
  window: Window;
  /** Tempat preview digambar di jendela itu. */
  root: HTMLElement;
}

function openWindow(): PreviewWindow | null {
  const popup = window.open("", "preview", "popup,width=520,height=860");
  if (!popup) return null;
  const doc = popup.document;
  const style = doc.createElement("style");
  style.textContent = [...document.styleSheets].flatMap((s) => [...s.cssRules].map((r) => r.cssText)).join("\n");
  doc.head.append(style);
  doc.documentElement.lang = "id";
  const root = doc.createElement("div");
  root.className = "popup-root";
  doc.body.append(root);
  // Untuk uji tampilan.
  if (import.meta.env.DEV) Object.assign(window, { previewWindow: popup });
  return { window: popup, root };
}

export function usePreviewWindow() {
  const [popup, setPopup] = useState<PreviewWindow | null>(null);

  useEffect(() => {
    // Sisa dari tampilan yang dimuat ulang.
    void api.closePreview();
    const unlisten = listen("preview-ditutup", () => {
      useStore.getState().setPlaying(false);
      setPopup(null);
    });
    return () => {
      void unlisten.then((stop) => stop());
      // Project ditutup: jendelanya ikut ditutup.
      void api.closePreview();
    };
  }, []);

  const detach = useCallback(() => {
    useStore.getState().setPlaying(false);
    const opened = openWindow();
    if (opened) setPopup(opened);
    else useStore.getState().fail("Jendela preview tidak bisa dibuka.");
  }, []);

  const attach = useCallback(() => {
    useStore.getState().setPlaying(false);
    setPopup(null);
    void api.closePreview();
  }, []);

  return { popup, detach, attach };
}
