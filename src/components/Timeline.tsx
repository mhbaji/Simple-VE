import { useState } from "react";
import type { PointerEvent } from "react";
import { short } from "../format";
import { docDuration } from "../state/commands";
import { useStore } from "../state/store";
import { partnerOf, visualOf } from "../state/tracks";
import type { Clip, Doc, Track } from "../types";
import { Icon } from "./Icon";
import { AutoCaptionButton } from "./AutoCaptionButton";
import { RecordButton, RecordingRow } from "./RecordButton";
import type { IconName } from "./Icon";

/** "Utama", lalu "Gambar 2, 3, …" ke atas; "Audio 1, 2, …" ke bawah. */
function labels(tracks: Track[]) {
  const free = tracks.filter((t) => t.kind === "visual" && !t.main);
  const audio = tracks.filter((t) => t.kind === "audio");
  return new Map(tracks.map((t) => [
    t.id,
    t.main ? "Utama" : t.kind === "visual" ? `Gambar ${free.length - free.indexOf(t) + 1}` : `Audio ${audio.indexOf(t) + 1}`,
  ]));
}

/** Warna klip menurut isinya. */
function kindOf(doc: Doc, track: Track, clip: Clip) {
  if (clip.caption !== undefined) return "caption";
  if (clip.text) return "text";
  if (clip.blurBox) return "blur";
  if (track.kind === "audio") return clip.role ?? (clip.part ? "voice" : "sound");
  return doc.media.find((m) => m.id === clip.mediaId)?.kind === "image" ? "image" : "video";
}

const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
const LABEL_WIDTH = 158;

/** Klip yang bertumpuk waktunya diletakkan di baris terpisah. */
function lanes(clips: Clip[]) {
  const ends: number[] = [];
  const row = new Map<string, number>();
  for (const clip of [...clips].sort((a, b) => a.start - b.start)) {
    let i = ends.findIndex((end) => end <= clip.start + 1e-6);
    if (i === -1) i = ends.length;
    ends[i] = clip.start + clip.duration;
    row.set(clip.id, i);
  }
  return { row, count: Math.max(1, ends.length) };
}

const LANE_HEIGHT = 28;

/** Ikuti penunjuk sampai dilepas. */
function drag(onMove: (x: number, y: number) => void, onUp: (x: number, y: number) => void) {
  const move = (e: globalThis.PointerEvent) => onMove(e.clientX, e.clientY);
  const up = (e: globalThis.PointerEvent) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    onUp(e.clientX, e.clientY);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}

/** Tampilan sementara selama klip digeser atau dipangkas. */
interface Ghost {
  id: string;
  left: number;
  width: number;
  /** Baris tujuan jika klip digeser ke baris lain. */
  over?: string;
}

export function Timeline() {
  const project = useStore((s) => s.open)!;
  const time = useStore((s) => s.time);
  const selected = useStore((s) => s.selected);
  const snapping = useStore((s) => s.snapping);
  const zoom = useStore((s) => s.zoom);
  const actions = useStore.getState();
  const { dispatch, seek } = actions;
  const [ghost, setGhost] = useState<Ghost | null>(null);

  const { doc } = project.history;
  const names = labels(doc.tracks);
  const pairs = new Set(doc.tracks.flatMap((t) => t.clips).filter((c) => selected.includes(c.id) && c.link).map((c) => c.link));
  const duration = docDuration(doc);
  const width = Math.max(600, duration * zoom + 80);
  const step = STEPS.find((s) => s * zoom >= 70) ?? STEPS[STEPS.length - 1];
  const ticks = Array.from({ length: Math.ceil(width / zoom / step) }, (_, i) => i * step);

  /** Tempelkan ke tepi klip lain, awal, atau playhead jika jaraknya dekat. */
  const snap = (t: number, skip?: string, withPlayhead = true) => {
    if (!snapping) return t;
    const own = doc.tracks.flatMap((tr) => tr.clips).find((c) => c.id === skip);
    const points = [0, ...doc.tracks.flatMap((tr) => tr.clips).filter((c) => c.id !== skip && (!own?.link || c.link !== own.link))
      .flatMap((c) => [c.start, c.start + c.duration])];
    if (withPlayhead) points.push(useStore.getState().time);
    const near = points.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a));
    return Math.abs(near - t) * zoom <= 8 ? near : t;
  };

  const scrub = (e: PointerEvent<HTMLDivElement>) => {
    const left = e.currentTarget.getBoundingClientRect().left;
    const go = (x: number) => seek(snap((x - left) / zoom, undefined, false));
    useStore.setState({ playing: false });
    go(e.clientX);
    drag(go, go);
  };

  /** Baris sejenis di bawah penunjuk. */
  const rowAt = (x: number, y: number, kind: Track["kind"]) => {
    const id = document.elementsFromPoint(x, y).map((el) => (el as HTMLElement).dataset?.track).find(Boolean);
    return doc.tracks.find((t) => t.id === id && t.kind === kind);
  };

  const grab = (e: PointerEvent, track: Track, clip: Clip) => {
    e.stopPropagation();
    const multi = e.ctrlKey || e.shiftKey;
    const current = useStore.getState().selected;
    useStore.setState({
      selected: multi
        ? current.includes(clip.id) ? current.filter((id) => id !== clip.id) : [...current, clip.id]
        : current.includes(clip.id) ? current : [clip.id],
    });
    if (multi || track.locked) return;
    // Suara pasangan digeser waktunya lewat klip gambarnya.
    const lead = visualOf(doc, clip.id) ?? clip;
    const home = doc.tracks.find((t) => t.clips.includes(lead))!;
    const startX = e.clientX;
    const startY = e.clientY;
    const still = (x: number, y: number) => Math.abs(x - startX) < 5 && Math.abs(y - startY) < 8;
    const moved = (x: number) => Math.max(0, snapMove(clip, clip.start + (x - startX) / zoom));
    drag(
      (x, y) => {
        if (still(x, y)) return;
        const over = rowAt(x, y, track.kind)?.id ?? track.id;
        const left = home.main ? clip.start * zoom + x - startX : moved(x) * zoom;
        setGhost({ id: clip.id, left, width: clip.duration * zoom, over: over === track.id ? undefined : over });
      },
      (x, y) => {
        setGhost(null);
        if (still(x, y)) {
          useStore.setState({ selected: [clip.id] });
          return;
        }
        const row = rowAt(x, y, track.kind) ?? track;
        // Baris yang dipilih berlaku untuk klip yang digenggam; waktunya untuk pasangannya juga.
        const target = row.id === track.id ? undefined : row.id;
        // Urutan di baris utama ditentukan oleh posisi tengah klip yang digeser.
        const center = clip.start + clip.duration / 2 + (x - startX) / zoom;
        if (home.main && (clip !== lead || !target)) {
          const toIndex = home.clips.filter((c) => c.id !== lead.id && c.start + c.duration / 2 < center).length;
          dispatch({ type: "moveClip", clipId: lead.id, toIndex }, "geser");
          if (target) dispatch({ type: "moveLayer", clipId: clip.id, start: lead.start, trackId: target }, "geser");
        } else {
          // Ke baris utama, posisinya disisipkan menurut titik tengah.
          const start = row.main ? Math.max(0, center) : moved(x);
          dispatch({ type: "moveLayer", clipId: clip.id, start, trackId: target });
        }
        actions.endGroup();
      },
    );
  };

  /** Snapping untuk klip yang dipindah: coba tepi kiri, lalu tepi kanan. */
  const snapMove = (clip: Clip, start: number) => {
    const left = snap(start, clip.id);
    if (left !== start) return left;
    return snap(start + clip.duration, clip.id) - clip.duration;
  };

  const trim = (e: PointerEvent, clip: Clip, edge: "start" | "end") => {
    e.stopPropagation();
    useStore.setState({ selected: [clip.id], playing: false });
    const startX = e.clientX;
    const origin = edge === "start" ? clip.start : clip.start + clip.duration;
    const at = (x: number) => snap(origin + (x - startX) / zoom, clip.id);
    drag(
      (x) => {
        const t = at(x);
        const [from, to] = edge === "start" ? [t, clip.start + clip.duration] : [clip.start, t];
        setGhost({ id: clip.id, left: from * zoom, width: Math.max(2, (to - from) * zoom) });
      },
      (x) => {
        setGhost(null);
        if (x !== startX) dispatch({ type: "trim", clipId: clip.id, edge, time: at(x) });
      },
    );
  };

  const tools: [IconName, string, () => void, boolean?][] = [
    ["split", "Split (S)", actions.splitAtPlayhead],
    ["copy", "Duplikat (Ctrl+D)", actions.duplicateSelected],
    ["trash", "Hapus (Delete)", actions.removeSelected],
    ["magnet", "Snapping", () => useStore.setState({ snapping: !snapping }), snapping],
    ["freeze", "Freeze frame", actions.freezeAtPlayhead],
    ["flip", "Flip", actions.flipSelected],
  ];

  return (
    <section className="timeline" aria-label="Timeline">
      <div className="timeline-tools">
        {tools.map(([icon, label, action, pressed]) => (
          <button key={icon} className="icon" aria-label={label} title={label} aria-pressed={pressed} onClick={action}>
            <Icon name={icon} />
          </button>
        ))}
        <RecordButton />
        {(["visual", "audio"] as const).map((kind) => (
          <button key={kind} title={kind === "visual" ? "Tambah baris gambar" : "Tambah baris audio"}
            onClick={() => dispatch({ type: "addTrack", kind, id: crypto.randomUUID() })}>
            + {kind === "visual" ? "Gambar" : "Audio"}
          </button>
        ))}
        <AutoCaptionButton />
        <div className="spacer" />
        <label className="zoom">
          Zoom timeline
          <input type="range" min={1} max={100} value={zoom}
            onChange={(e) => useStore.setState({ zoom: +e.target.value })} />
        </label>
      </div>
      <div className="timeline-scroll">
        <div className="timeline-content" style={{ width: width + LABEL_WIDTH + 2 }}>
          <div className="row ruler-row">
            <div className="track-label" />
            <div className="ruler" style={{ width }} onPointerDown={scrub}>
              {ticks.map((t) => (
                <span key={t} style={{ left: t * zoom }}>{short(t)}</span>
              ))}
            </div>
          </div>
          {doc.tracks.map((track) => {
            const stacked = track.main ? null : lanes(track.clips);
            const name = names.get(track.id)!;
            const toggles = [
              track.kind === "visual" ? ["hidden", "eye", "Sembunyikan"] as const : ["muted", "sound", "Bisukan"] as const,
              ["locked", "lock", "Kunci"] as const,
            ];
            return (
              <div key={track.id} className={`row ${track.kind} ${track.main ? "main" : ""}`}
                style={stacked && stacked.count > 1 ? { height: stacked.count * LANE_HEIGHT } : undefined}>
                <div className="track-label">
                  <span>{name}</span>
                  {toggles.map(([key, icon, label]) => (
                    <button key={key} aria-pressed={track[key]} title={`${label} baris`} aria-label={`${label} baris ${name}`}
                      onClick={() => dispatch({ type: "setTrack", trackId: track.id, patch: { [key]: !track[key] } })}>
                      <Icon name={icon} size={12} />
                    </button>
                  ))}
                  {!track.main && !track.clips.length && (
                    <button title="Hapus baris kosong" aria-label={`Hapus baris ${name}`}
                      onClick={() => dispatch({ type: "removeTrack", trackId: track.id })}>
                      <Icon name="trash" size={12} />
                    </button>
                  )}
                </div>
                <div className={`lane ${track.hidden || track.muted ? "off" : ""} ${ghost?.over === track.id ? "drop" : ""}`}
                  data-track={track.id} style={{ width }}
                  onPointerDown={(e) => { useStore.setState({ selected: [] }); scrub(e); }}>
                  {track.clips.map((clip) => {
                    const title = clip.blurBox ? "Blur" : clip.caption ?? clip.text?.content ?? doc.media.find((m) => m.id === clip.mediaId)?.name;
                    const lane = stacked && stacked.count > 1
                      ? { top: stacked.row.get(clip.id)! * LANE_HEIGHT + 2, bottom: "auto", height: LANE_HEIGHT - 4 }
                      : undefined;
                    const shown = ghost?.id === clip.id ? ghost : null;
                    // Pasangan ikut menunjukkan posisi sementara.
                    const twin = ghost && (partnerOf(doc, ghost.id)?.id === clip.id || visualOf(doc, ghost.id)?.id === clip.id) ? ghost : null;
                    const marks = [
                      track.main && clip.freeze && "❄",
                      clip.speed !== 1 && `${+clip.speed.toFixed(2)}x`,
                      track.kind === "audio" && clip.muted && "bisu",
                    ].filter(Boolean).join(" ");
                    const classes = [
                      "clip", `c-${kindOf(doc, track, clip)}`,
                      selected.includes(clip.id) ? "selected" : clip.link && pairs.has(clip.link) ? "paired" : "",
                      shown ? "moving" : "",
                      track.main && clip.dissolve ? "dissolve" : "",
                    ];
                    return (
                      <div key={clip.id} title={title} className={classes.join(" ")}
                        style={{ ...lane, left: (shown ?? twin)?.left ?? clip.start * zoom,
                          width: Math.max(2, ((shown ?? twin)?.width ?? clip.duration * zoom) - 2) }}
                        onPointerDown={(e) => grab(e, track, clip)}>
                        {marks && <b>{marks}</b>}
                        {title}
                        {!track.locked && (["start", "end"] as const).map((edge) => (
                          <i key={edge} className={`handle ${edge}`} title={edge === "start" ? "Atur titik awal" : "Atur titik akhir"}
                            onPointerDown={(e) => trim(e, clip, edge)} />
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <RecordingRow zoom={zoom} width={width} />
          <div className="playhead" style={{ left: LABEL_WIDTH + time * zoom }} />
        </div>
      </div>
    </section>
  );
}
