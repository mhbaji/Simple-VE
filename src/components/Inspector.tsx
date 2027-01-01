import { useState } from "react";
import { timecode } from "../format";
import { useStore } from "../state/store";
import type { ClipProps, Crop } from "../types";

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  text: string;
  onChange: (value: number) => void;
}

function Slider({ label, text, onChange, step = 1, ...range }: SliderProps) {
  const { endGroup } = useStore.getState();
  return (
    <label className="slider">
      <span><span>{label}</span><span>{text}</span></span>
      <input type="range" aria-label={label} step={step} {...range} onChange={(e) => onChange(+e.target.value)}
        onPointerUp={endGroup} onBlur={endGroup} />
    </label>
  );
}

const SIDES: [keyof Crop, keyof Crop, string][] = [
  ["left", "right", "Potong kiri"],
  ["right", "left", "Potong kanan"],
  ["top", "bottom", "Potong atas"],
  ["bottom", "top", "Potong bawah"],
];

export function Inspector() {
  const doc = useStore((s) => s.open)!.history.doc;
  const selected = useStore((s) => s.selected);
  const { dispatch, flipSelected, detachSelected } = useStore.getState();
  const [cropping, setCropping] = useState(false);

  const found = doc.tracks.flatMap((t) => t.clips.filter((c) => selected.includes(c.id)).map((c) => ({ track: t, clip: c })));
  const first = found[0];
  const media = first && doc.media.find((m) => m.id === first.clip.mediaId);
  if (!first || !media) {
    return <aside className="inspector"><p className="muted">Pilih klip di timeline.</p></aside>;
  }
  const { clip, track } = first;
  const ids = found.map((f) => f.clip.id);
  const picture = track.kind === "video";

  const set = (patch: Partial<ClipProps>, key?: string) =>
    dispatch({ type: "updateClips", clipIds: ids, patch }, key && `${key}:${ids.join()}`);
  const pct = (v: number) => `${Math.round(v * 100)}%`;

  const fade = (key: "fadeIn" | "fadeOut", label: string) => (
    <>
      <button aria-pressed={clip[key] > 0} onClick={() => set({ [key]: clip[key] ? 0 : Math.min(0.5, clip.duration) })}>
        {label}
      </button>
      {clip[key] > 0 && (
        <Slider label={`Lama ${label.toLowerCase()}`} value={clip[key]} min={0.1} max={3} step={0.1}
          text={`${clip[key].toFixed(1)} dtk`} onChange={(v) => set({ [key]: v }, key)} />
      )}
    </>
  );

  return (
    <aside className="inspector">
      <h2>{ids.length > 1 ? `${ids.length} klip dipilih` : `Klip: ${media.name}`}</h2>
      {ids.length === 1 && (
        <p className="muted">
          {timecode(clip.start)} · {clip.duration.toFixed(2)} dtk{picture && ` · ${media.width} × ${media.height}`}
        </p>
      )}
      <fieldset disabled={track.locked}>
        {picture && (
          <Slider label="Zoom" value={clip.zoom * 100} min={50} max={400} text={pct(clip.zoom)}
            onChange={(v) => set({ zoom: v / 100 }, "zoom")} />
        )}
        {!clip.freeze && (
          <>
            {/* geseran logaritmis: 1x ada di tengah */}
            <Slider label="Kecepatan" value={Math.log2(clip.speed)} min={-2} max={2} step={0.05}
              text={`${clip.speed.toFixed(2).replace(".", ",")}x`}
              onChange={(v) => dispatch({ type: "setSpeed", clipIds: ids, speed: Math.round(2 ** v * 100) / 100 }, `speed:${ids.join()}`)} />
            <Slider label="Volume" value={Math.round(clip.volume * 100)} min={0} max={200} text={pct(clip.volume)}
              onChange={(v) => set({ volume: v / 100 }, "volume")} />
          </>
        )}
        {picture && (
          <>
            <Slider label="Geser mendatar" value={clip.x * 100} min={-100} max={100} text={pct(clip.x)}
              onChange={(v) => set({ x: v / 100 }, "x")} />
            <Slider label="Geser tegak" value={clip.y * 100} min={-100} max={100} text={pct(clip.y)}
              onChange={(v) => set({ y: v / 100 }, "y")} />
            <div className="pair">
              <button aria-pressed={cropping} onClick={() => setCropping(!cropping)}>Crop</button>
              <button onClick={() => set({ rotate: ((clip.rotate + 90) % 360) as ClipProps["rotate"] })}>Putar 90°</button>
              <button aria-pressed={clip.flip} onClick={flipSelected}>Flip</button>
              <button aria-pressed={clip.background === "blur"}
                onClick={() => set({ background: clip.background === "blur" ? "color" : "blur" })}>Latar blur</button>
            </div>
            {cropping && SIDES.map(([side, opposite, label]) => (
              <Slider key={side} label={label} value={Math.round(clip.crop[side] * 100)} min={0} max={90}
                text={pct(clip.crop[side])}
                // sisakan minimal 10% gambar
                onChange={(v) => set({ crop: { ...clip.crop, [side]: Math.min(v / 100, 0.9 - clip.crop[opposite]) } }, `crop-${side}`)} />
            ))}
            {clip.background === "color" && (
              <label className="color">
                Warna latar
                <input type="color" value={clip.color} onChange={(e) => set({ color: e.target.value }, "color")}
                  onBlur={useStore.getState().endGroup} />
              </label>
            )}
            <button onClick={() => set({ zoom: 1, x: 0, y: 0, rotate: 0, flip: false, crop: { left: 0, top: 0, right: 0, bottom: 0 } })}>
              Kembalikan posisi
            </button>
          </>
        )}
        <div className="pair">
          {fade("fadeIn", "Fade masuk")}
          {fade("fadeOut", "Fade keluar")}
        </div>
        {!clip.freeze && (
          <div className="pair">
            {picture && (
              <button disabled={!media.hasAudio || clip.muted} onClick={detachSelected}>Pisah audio</button>
            )}
            <button aria-pressed={clip.muted} onClick={() => set({ muted: !clip.muted })}>Bisukan</button>
          </div>
        )}
      </fieldset>
    </aside>
  );
}
