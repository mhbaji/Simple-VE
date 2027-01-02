import type { PointerEvent } from "react";
import { frameSize } from "../render";
import { activeCaption, captionClips, highlightWord } from "../state/captions";
import { docDuration } from "../state/commands";
import { useStore } from "../state/store";
import { captionImage, textPlacement } from "../textImage";

/** Caption di preview: gambar yang sama dengan yang ditempel saat ekspor. */
export function CaptionOverlay({ size }: { size: { width: number; height: number } }) {
  const doc = useStore((s) => s.open)!.history.doc;
  const time = useStore((s) => s.time);
  const selected = useStore((s) => s.selected);
  const { dispatch, endGroup } = useStore.getState();
  const track = doc.tracks.find((t) => t.kind === "caption")!;
  const duration = docDuration(doc);
  const clip = activeCaption(captionClips(doc), Math.min(time, duration - 0.001));
  if (!size.width || track.hidden || !clip?.caption?.trim()) return null;

  const full = frameSize(doc.ratio, 1080);
  const scale = size.width / full.width;
  const style = doc.captionStyle;
  const image = captionImage(style, clip.caption, highlightWord(clip, time - clip.start), full);
  const p = textPlacement(image, full, 0, style.y);

  // Geser tegak; berlaku untuk semua caption.
  const drag = (e: PointerEvent) => {
    useStore.setState({ selected: [clip.id], playing: false });
    if (track.locked) return;
    const from = e.clientY;
    const onMove = (ev: globalThis.PointerEvent) => {
      if (Math.abs(ev.clientY - from) < 3) return;
      const y = Math.max(-0.45, Math.min(0.45, style.y + (ev.clientY - from) / size.height));
      dispatch({ type: "setCaptionStyle", patch: { y } }, "caption-y");
    };
    const onUp = () => {
      win.removeEventListener("pointermove", onMove);
      win.removeEventListener("pointerup", onUp);
      win.removeEventListener("pointercancel", onUp);
      endGroup();
    };
    // Jendela tempat preview tampil (bisa jendela terpisah).
    const win = (e.currentTarget as Element).ownerDocument.defaultView!;
    win.addEventListener("pointermove", onMove);
    win.addEventListener("pointerup", onUp);
    win.addEventListener("pointercancel", onUp);
  };

  return (
    <div className={`item caption ${selected.includes(clip.id) ? "selected" : ""}`} onPointerDown={drag}
      style={{ left: p.left * scale, top: p.top * scale, width: p.width * scale, height: p.height * scale }}>
      <img src={image.toDataURL()} alt={clip.caption} draggable={false} style={{ width: "100%", height: "100%" }} />
    </div>
  );
}
