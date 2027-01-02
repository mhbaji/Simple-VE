import { api } from "../api";
import { useState } from "react";
import { timecode } from "../format";
import { docDuration } from "../state/commands";
import { FONTS } from "../textImage";
import { useStore } from "../state/store";
import { partnerOf } from "../state/tracks";
import { CleanButtons } from "./CleanButtons";
import type { Adjust, Clip, ClipProps, Crop, Media, TextStyle } from "../types";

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

const ADJUST: [keyof Adjust, string][] = [
  ["brightness", "Kecerahan"],
  ["contrast", "Kontras"],
  ["saturation", "Saturasi"],
];

/** Di bawah ini dianggap hening (dB, per 50 ms). */
const SILENCE_DB = -45;

async function trimSilence(clip: Clip, media: Media) {
  const levels = await api.audioLevels(media.path);
  const first = Math.floor(clip.in / 0.05);
  const heard = levels
    .slice(first, Math.ceil((clip.in + clip.duration * clip.speed) / 0.05))
    .flatMap((db, i) => (db > SILENCE_DB ? [(first + i) * 0.05] : []));
  if (!heard.length) return;
  const at = (source: number) => clip.start + (source - clip.in) / clip.speed;
  const { dispatch, endGroup } = useStore.getState();
  // Akhir dulu: memotong awal menggeser posisi klip.
  dispatch({ type: "trim", clipId: clip.id, edge: "end", time: at(heard.at(-1)! + 0.1) }, "hening");
  if (heard[0] > clip.in) dispatch({ type: "trim", clipId: clip.id, edge: "start", time: at(heard[0]) }, "hening");
  endGroup();
}

export function Inspector() {
  const doc = useStore((s) => s.open)!.history.doc;
  const selected = useStore((s) => s.selected);
  const { dispatch, flipSelected, unlinkSelected } = useStore.getState();
  const [cropping, setCropping] = useState(false);
  const [advance, setAdvance] = useState(false);
  const addBlur = () => {
    const id = crypto.randomUUID();
    dispatch({ type: "addBlur", clipId: id, time: useStore.getState().time });
    useStore.setState({ selected: [id], playing: false });
  };

  const found = doc.tracks.flatMap((t) => t.clips.filter((c) => selected.includes(c.id)).map((c) => ({ track: t, clip: c })));
  const first = found[0];
  const media = first && doc.media.find((m) => m.id === first.clip.mediaId);
  if (!first || (!media && !first.clip.text && !first.clip.blurBox && first.clip.caption === undefined)) {
    return (
      <aside className="inspector">
        <p className="muted">Pilih klip di timeline.</p>
        <button onClick={addBlur}>Tambah kotak blur</button>
      </aside>
    );
  }
  const { clip, track } = first;
  const ids = found.map((f) => f.clip.id);
  const main = !!track.main;
  // Suara klip gambar ada di klip pasangannya.
  const partner = partnerOf(doc, clip.id);
  const sound = partner ?? clip;
  const soundMedia = doc.media.find((m) => m.id === sound.mediaId);
  const text = clip.text;
  const caption = clip.caption !== undefined;
  const picture = track.kind === "visual" && !!media;
  const still = clip.freeze && !main; // gambar dan teks: lamanya bisa diatur

  const set = (patch: Partial<ClipProps>, key?: string) =>
    dispatch({ type: "updateClips", clipIds: ids, patch }, key && `${key}:${ids.join()}`);
  const pct = (v: number) => `${Math.round(v * 100)}%`;

  const setText = (patch: Partial<TextStyle>, key?: string) => set({ text: { ...text!, ...patch } }, key);
  const check = (label: string, checked: boolean, onChange: (v: boolean) => void) => (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );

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
      <div className="pair">
        <button aria-pressed={!advance} onClick={() => setAdvance(false)}>Dasar</button>
        <button aria-pressed={advance} onClick={() => setAdvance(true)}>Advance</button>
      </div>
      <h2>{ids.length > 1 ? `${ids.length} klip dipilih` : caption ? "Caption" : text ? "Pengaturan teks" : clip.blurBox ? "Kotak blur" : `Klip: ${media!.name}`}</h2>
      {ids.length === 1 && (
        <p className="muted">
          {timecode(clip.start)} · {clip.duration.toFixed(2)} dtk{picture && ` · ${media!.width} × ${media!.height}`}
        </p>
      )}
      {advance && (
        <>
          {picture ? (
            <fieldset disabled={track.locked}>
              {ADJUST.map(([key, label]) => {
                const value = clip.adjust?.[key] ?? 0;
                return (
                  <Slider key={key} label={label} value={value} min={-100} max={100} text={String(value)}
                    onChange={(v) => set({ adjust: { brightness: 0, contrast: 0, saturation: 0, ...clip.adjust, [key]: v } }, `warna-${key}`)} />
                );
              })}
              <button disabled={!clip.adjust} onClick={() => set({ adjust: undefined })}>Kembalikan warna</button>
            </fieldset>
          ) : (
            !clip.blurBox && <p className="muted">Warna hanya untuk klip video dan gambar.</p>
          )}
          <button onClick={addBlur}>Tambah kotak blur</button>
          <p className="muted">Posisi blur digeser di preview, durasinya diatur di timeline.</p>
        </>
      )}
      <fieldset disabled={track.locked} hidden={advance && !clip.blurBox}>
        {clip.blurBox && ids.length === 1 && (["width", "height"] as const).map((side) => (
          <Slider key={side} label={side === "width" ? "Lebar kotak" : "Tinggi kotak"}
            value={Math.round(clip.blurBox![side] * 100)} min={4} max={100} text={pct(clip.blurBox![side])}
            onChange={(v) => set({ blurBox: { ...clip.blurBox!, [side]: v / 100 } }, `blur-${side}`)} />
        ))}
        {caption && ids.length === 1 && (
          <>
            <textarea aria-label="Teks caption" rows={2} value={clip.caption}
              onChange={(e) => set({ caption: e.target.value }, "caption")} onBlur={useStore.getState().endGroup} />
            <p className="muted">Gaya caption diatur di menu Caption.</p>
          </>
        )}
        {text && ids.length === 1 && (
          <>
            <textarea aria-label="Isi teks" rows={2} value={text.content}
              onChange={(e) => setText({ content: e.target.value }, "isi")} onBlur={useStore.getState().endGroup} />
            <label className="field">
              Font
              <select value={text.font} onChange={(e) => setText({ font: e.target.value })}>
                {FONTS.map((f) => <option key={f}>{f}</option>)}
              </select>
            </label>
            <Slider label="Ukuran" value={text.size} min={12} max={160} text={String(text.size)}
              onChange={(v) => setText({ size: v }, "size")} />
            <label className="color">
              Warna
              <input type="color" value={text.color} onChange={(e) => setText({ color: e.target.value }, "warna")}
                onBlur={useStore.getState().endGroup} />
            </label>
            {check("Tebal", text.bold, (bold) => setText({ bold }))}
            {check("Bayangan", text.shadow, (shadow) => setText({ shadow }))}
            {check("Latar belakang", text.background, (background) => setText({ background }))}
            {text.background && (
              <label className="color">
                Warna latar
                <input type="color" value={text.backgroundColor}
                  onChange={(e) => setText({ backgroundColor: e.target.value }, "latar")} onBlur={useStore.getState().endGroup} />
              </label>
            )}
            <button onClick={() => set({ x: 0 })}>Tengahkan mendatar</button>
          </>
        )}
        {still && ids.length === 1 && (
          <>
            <Slider label="Mulai" value={clip.start} min={0} max={Math.max(docDuration(doc), clip.start)} step={0.1}
              text={`${clip.start.toFixed(1)} dtk`}
              onChange={(v) => dispatch({ type: "moveLayer", clipId: clip.id, start: v }, `mulai:${clip.id}`)} />
            <Slider label="Durasi" value={clip.duration} min={0.5} max={Math.max(30, clip.duration)} step={0.1}
              text={`${clip.duration.toFixed(1)} dtk`}
              onChange={(v) => dispatch({ type: "trim", clipId: clip.id, edge: "end", time: clip.start + v }, `durasi:${clip.id}`)} />
          </>
        )}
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
            <Slider label="Volume" value={Math.round(sound.volume * 100)} min={0} max={200} text={pct(sound.volume)}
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
              {main && (
                <button aria-pressed={clip.background === "blur"}
                  onClick={() => set({ background: clip.background === "blur" ? "color" : "blur" })}>Latar blur</button>
              )}
            </div>
            {cropping && SIDES.map(([side, opposite, label]) => (
              <Slider key={side} label={label} value={Math.round(clip.crop[side] * 100)} min={0} max={90}
                text={pct(clip.crop[side])}
                // sisakan minimal 10% gambar
                onChange={(v) => set({ crop: { ...clip.crop, [side]: Math.min(v / 100, 0.9 - clip.crop[opposite]) } }, `crop-${side}`)} />
            ))}
            {main && clip.background === "color" && (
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
        {main && ids.length === 1 && track.clips[0].id !== clip.id && (
          <>
            <button aria-pressed={!!clip.dissolve}
              onClick={() => set({ dissolve: clip.dissolve ? 0 : Math.min(0.5, clip.duration) })}>
              Cross dissolve dari klip sebelumnya
            </button>
            {!!clip.dissolve && (
              <Slider label="Lama cross dissolve" value={clip.dissolve} min={0.1} max={3} step={0.1}
                text={`${clip.dissolve.toFixed(1)} dtk`} onChange={(v) => set({ dissolve: v }, "dissolve")} />
            )}
          </>
        )}
        {!caption && !clip.blurBox && (
          <div className="pair">
            {fade("fadeIn", "Fade masuk")}
            {fade("fadeOut", "Fade keluar")}
          </div>
        )}
        {clip.role === "music" &&
          check("Kecilkan otomatis saat ada suara bicara", clip.duck, (duck) => {
            set({ duck });
            void useStore.getState().ensureLevels();
          })}
        {!clip.freeze && ids.length === 1 && soundMedia?.hasAudio && <CleanButtons clip={sound} media={soundMedia} />}
        {!clip.freeze && ids.length === 1 && media?.kind === "audio" && (
          <button onClick={() => void trimSilence(clip, media)}>Potong bagian hening</button>
        )}
        {!clip.freeze && (
          <div className="pair">
            {clip.link && (
              <button title="Gambar dan suara diedit sendiri-sendiri" onClick={unlinkSelected}>Lepas pasangan</button>
            )}
            <button aria-pressed={sound.muted} onClick={() => set({ muted: !sound.muted })}>Bisukan</button>
          </div>
        )}
      </fieldset>
    </aside>
  );
}
