// Kolom preview di kanan, setinggi jendela, lebarnya bisa digeser.
import { useState } from "react";
import type { PointerEvent, ReactNode } from "react";

const KEY = "lebarPreview";
const MIN = 300;
/** Sisa lebar untuk menu, panel, dan pengaturan di kiri. */
const LEFT = 620;

const clamp = (width: number) => Math.round(Math.max(MIN, Math.min(width, window.innerWidth - LEFT)));

export function PreviewColumn({ children }: { children: ReactNode }) {
  const [width, setWidth] = useState(() => Number(localStorage.getItem(KEY)) || clamp(window.innerWidth * 0.34));

  const resize = (to: number) => {
    const next = clamp(to);
    setWidth(next);
    localStorage.setItem(KEY, String(next));
  };

  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    handle.onpointermove = (ev) => resize(window.innerWidth - ev.clientX);
    handle.onlostpointercapture = () => (handle.onpointermove = null);
  };

  return (
    <>
      <div className="splitter" role="separator" aria-orientation="vertical" aria-label="Lebar preview" tabIndex={0}
        title="Geser untuk mengubah lebar preview" onPointerDown={drag}
        onKeyDown={(e) => {
          const step = e.key === "ArrowLeft" ? 20 : e.key === "ArrowRight" ? -20 : 0;
          if (!step) return;
          e.preventDefault();
          e.stopPropagation();
          resize(clamp(width) + step);
        }} />
      {/* Batas CSS ikut berlaku saat jendela dikecilkan. */}
      <div className="preview-column" style={{ width: `clamp(${MIN}px, ${width}px, calc(100vw - ${LEFT}px))` }}>
        {children}
      </div>
    </>
  );
}
