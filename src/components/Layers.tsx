// Gambar, B-roll, dan teks di atas video utama.
import { useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent, ReactNode } from "react";
import { blurSigma, cssFilter, fadeLevel, frameSize, layerOrder, place } from "../render";
import type { Placement } from "../render";
import { docDuration } from "../state/commands";
import { cacheKey, useStore } from "../state/store";
import { textImage, textPlacement } from "../textImage";
import type { Clip, Media } from "../types";
import { useFollow, useSource } from "./follow";

interface Size {
  width: number;
  height: number;
}

/** Crop, putar, dan balik: sama dengan urutan filter di ekspor. */
function Framed({ rect, clip, children }: { rect: Placement; clip: Clip; children: (style: CSSProperties) => ReactNode }) {
  const { crop } = clip;
  const width = rect.width / (1 - crop.left - crop.right);
  const height = rect.height / (1 - crop.top - crop.bottom);
  const turned = clip.rotate % 180 !== 0;
  return (
    <div className="picture" style={{ left: 0, top: 0, width: "100%", height: "100%" }}>
      <div style={{ position: "absolute", left: -crop.left * width, top: -crop.top * height, width, height }}>
        {children({
          position: "absolute",
          left: "50%",
          top: "50%",
          width: turned ? height : width,
          height: turned ? width : height,
          transform: `translate(-50%, -50%) scaleX(${clip.flip ? -1 : 1}) rotate(${clip.rotate}deg)`,
        })}
      </div>
    </div>
  );
}

function OverlayVideo({ clip, media, style, trackMuted }: { clip: Clip; media: Media; style: CSSProperties; trackMuted: boolean }) {
  const src = useSource(media);
  const ref = useRef<HTMLVideoElement>(null);
  useFollow(ref, clip, trackMuted ? 0 : 1, src);
  const { requestProxy } = useStore.getState();
  const proxy = useStore((s) => s.open!.cache[cacheKey(media)]?.proxy);
  return src ? (
    <video ref={ref} src={src} preload="auto" crossOrigin="anonymous" style={style}
      onError={() => !proxy && requestProxy(media)} />
  ) : null;
}

function OverlayImage({ media, style }: { media: Media; style: CSSProperties }) {
  const src = useSource(media);
  return src ? <img src={src} alt="" draggable={false} style={style} /> : null;
}

/** Tempelkan tepi atau tengah objek ke garis tengah dan garis grid. */
function snapAxis(start: number, length: number, frame: number, lines: number[]) {
  let best = 0;
  let distance = 6;
  for (const line of lines) {
    for (const point of [start, start + length / 2, start + length]) {
      const delta = line * frame - point;
      if (Math.abs(delta) < distance) {
        best = delta;
        distance = Math.abs(delta);
      }
    }
  }
  return start + best;
}

export function Layers({ size, grid }: { size: Size; grid: boolean }) {
  const doc = useStore((s) => s.open)!.history.doc;
  const time = useStore((s) => s.time);
  const selected = useStore((s) => s.selected);
  const snapping = useStore((s) => s.snapping);
  const n = useStore((s) => s.settings)!.gridSize;
  const { dispatch, endGroup } = useStore.getState();
  const [editing, setEditing] = useState<string | null>(null);

  const track = doc.tracks.find((t) => t.kind === "overlay")!;
  const duration = docDuration(doc);
  const active = useMemo(
    () => layerOrder(track.clips),
    [track.clips],
  ).filter((c) => {
    const end = c.start + c.duration;
    return time >= c.start && (time < end || (time >= duration - 0.001 && end >= duration - 0.001));
  });
  if (!size.width) return null;

  // Teks digambar pada ukuran hasil ekspor lalu diperkecil.
  const full = frameSize(doc.ratio, 1080);
  const scale = size.width / full.width;

  const move = (e: PointerEvent, clip: Clip, rect: Placement) => {
    e.stopPropagation();
    useStore.setState({ selected: [clip.id], playing: false });
    if (track.locked || editing === clip.id) return;
    const from = { x: e.clientX, y: e.clientY };
    const lines = [0.5, ...(grid ? Array.from({ length: n + 1 }, (_, i) => i / n) : [])];
    const onMove = (ev: globalThis.PointerEvent) => {
      const dx = ev.clientX - from.x;
      const dy = ev.clientY - from.y;
      if (Math.abs(dx) + Math.abs(dy) < 3) return;
      let left = rect.left + dx;
      let top = rect.top + dy;
      if (snapping) {
        left = snapAxis(left, rect.width, size.width, lines);
        top = snapAxis(top, rect.height, size.height, lines);
      }
      dispatch(
        { type: "updateClips", clipIds: [clip.id], patch: { x: clip.x + (left - rect.left) / size.width, y: clip.y + (top - rect.top) / size.height } },
        `pindah:${clip.id}`,
      );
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
    <>
      {active.map((clip) => {
        const media = doc.media.find((m) => m.id === clip.mediaId);
        const image = clip.text && textImage(clip.text, full);
        let rect: Placement;
        if (image) {
          const p = textPlacement(image, full, clip.x, clip.y);
          rect = { left: p.left * scale, top: p.top * scale, width: p.width * scale, height: p.height * scale };
        } else if (clip.blurBox) {
          const width = clip.blurBox.width * size.width;
          const height = clip.blurBox.height * size.height;
          rect = { left: (size.width - width) / 2 + clip.x * size.width, top: (size.height - height) / 2 + clip.y * size.height, width, height };
        } else if (media) rect = place(size, media, clip);
        else return null;
        return (
          <div key={clip.id} className={`item ${selected.includes(clip.id) ? "selected" : ""}`}
            style={{ ...rect, visibility: track.hidden ? "hidden" : "visible",
              // Di elemen ini, bukan di anaknya: induk yang tembus pandang mematikan backdrop-filter.
              ...(clip.blurBox && { backdropFilter: `blur(${blurSigma(size)}px)` }) }}
            onPointerDown={(e) => move(e, clip, rect)}
            onDoubleClick={() => clip.text && !track.locked && setEditing(clip.id)}>
            <div style={{ position: "absolute", inset: 0, opacity: fadeLevel(clip, time - clip.start), filter: cssFilter(clip.adjust) }}>
              {image && <img src={image.toDataURL()} alt={clip.text!.content} draggable={false} style={{ width: "100%", height: "100%" }} />}
              {media && (
                <Framed rect={rect} clip={clip}>
                  {(style) =>
                    media.kind === "image"
                      ? <OverlayImage media={media} style={style} />
                      : <OverlayVideo clip={clip} media={media} style={style} trackMuted={track.muted} />}
                </Framed>
              )}
            </div>
            {editing === clip.id && clip.text && (
              <textarea autoFocus aria-label="Edit teks" value={clip.text.content}
                onPointerDown={(e) => e.stopPropagation()}
                onChange={(e) => dispatch({ type: "updateClips", clipIds: [clip.id], patch: { text: { ...clip.text!, content: e.target.value } } }, `teks:${clip.id}`)}
                onKeyDown={(e) => e.key === "Escape" && e.currentTarget.blur()}
                onBlur={() => { setEditing(null); endGroup(); }} />
            )}
          </div>
        );
      })}
    </>
  );
}
