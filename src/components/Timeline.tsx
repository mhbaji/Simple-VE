import { useState } from "react";
import type { PointerEvent } from "react";
import { short } from "../format";
import { docDuration } from "../state/commands";
import { useStore } from "../state/store";
import type { Clip, Track, TrackKind } from "../types";
import { Icon } from "./Icon";
import { RecordButton, RecordingRow } from "./RecordButton";
import type { IconName } from "./Icon";

const LABELS: Record<TrackKind, string> = {
  overlay: "Overlay",
  video: "Video",
  audio: "Audio klip",
  caption: "Caption",
  voiceover: "Voice over",
  music: "Musik",
  sfx: "Efek suara",
};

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
function drag(onMove: (x: number) => void, onUp: (x: number) => void) {
  const move = (e: globalThis.PointerEvent) => onMove(e.clientX);
  const up = (e: globalThis.PointerEvent) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    onUp(e.clientX);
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
  const duration = docDuration(doc);
  const width = Math.max(600, duration * zoom + 80);
  const step = STEPS.find((s) => s * zoom >= 70) ?? STEPS[STEPS.length - 1];
  const ticks = Array.from({ length: Math.ceil(width / zoom / step) }, (_, i) => i * step);

  /** Tempelkan ke tepi klip lain, awal, atau playhead jika jaraknya dekat. */
  const snap = (t: number, skip?: string, withPlayhead = true) => {
    if (!snapping) return t;
    const points = [0, ...doc.tracks.flatMap((tr) => tr.clips).filter((c) => c.id !== skip)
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
    const startX = e.clientX;
    const moved = (x: number) => Math.max(0, snapMove(clip, clip.start + (x - startX) / zoom));
    drag(
      (x) => {
        if (Math.abs(x - startX) < 5) return;
        const left = track.kind === "video" ? clip.start * zoom + x - startX : moved(x) * zoom;
        setGhost({ id: clip.id, left, width: clip.duration * zoom });
      },
      (x) => {
        setGhost(null);
        if (Math.abs(x - startX) < 5) {
          useStore.setState({ selected: [clip.id] });
          return;
        }
        if (track.kind !== "video") {
          dispatch({ type: "moveLayer", clipId: clip.id, start: moved(x) });
          return;
        }
        // Urutan baru ditentukan oleh posisi tengah klip yang digeser.
        const center = clip.start + clip.duration / 2 + (x - startX) / zoom;
        const toIndex = track.clips.filter((c) => c.id !== clip.id && c.start + c.duration / 2 < center).length;
        dispatch({ type: "moveClip", clipId: clip.id, toIndex });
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
            const recordingRow = track.kind === "music" ? <RecordingRow key="rekaman" zoom={zoom} width={width} /> : null;
            const stacked = track.kind === "video" ? null : lanes(track.clips);
            return [
            recordingRow,
            <div key={track.id} className={`row ${track.kind}`}
              style={stacked && stacked.count > 1 ? { height: stacked.count * LANE_HEIGHT } : undefined}>
              <div className="track-label">
                <span>{LABELS[track.kind]}</span>
                {(
                  [
                    ["hidden", "eye", "Sembunyikan"],
                    ["muted", "sound", "Bisukan"],
                    ["locked", "lock", "Kunci"],
                  ] as const
                ).map(([key, icon, label]) => (
                  <button key={key} aria-pressed={track[key]} title={`${label} track`}
                    aria-label={`${label} track ${LABELS[track.kind]}`}
                    onClick={() => dispatch({ type: "setTrack", trackId: track.id, patch: { [key]: !track[key] } })}>
                    <Icon name={icon} size={12} />
                  </button>
                ))}
              </div>
              <div className={`lane ${track.hidden ? "off" : ""}`} style={{ width }}
                onPointerDown={(e) => { useStore.setState({ selected: [] }); scrub(e); }}>
                {track.clips.map((clip) => {
                  const name = clip.blurBox ? "Blur" : clip.caption ?? clip.text?.content ?? doc.media.find((m) => m.id === clip.mediaId)?.name;
                  const lane = stacked && stacked.count > 1
                    ? { top: stacked.row.get(clip.id)! * LANE_HEIGHT + 2, bottom: "auto", height: LANE_HEIGHT - 4 }
                    : undefined;
                  const shown = ghost?.id === clip.id ? ghost : null;
                  const marks = [
                    track.kind === "video" && clip.freeze && "❄",
                    clip.speed !== 1 && `${+clip.speed.toFixed(2)}x`,
                    !clip.freeze && clip.muted && "bisu",
                  ].filter(Boolean).join(" ");
                  return (
                    <div key={clip.id} title={name}
                      className={`clip ${selected.includes(clip.id) ? "selected" : ""} ${shown ? "moving" : ""} ${track.kind === "video" && clip.dissolve ? "dissolve" : ""}`}
                      style={{ ...lane, left: shown?.left ?? clip.start * zoom, width: Math.max(2, (shown?.width ?? clip.duration * zoom) - 2) }}
                      onPointerDown={(e) => grab(e, track, clip)}>
                      {marks && <b>{marks}</b>}
                      {name}
                      {!track.locked && (["start", "end"] as const).map((edge) => (
                        <i key={edge} className={`handle ${edge}`} title={edge === "start" ? "Atur titik awal" : "Atur titik akhir"}
                          onPointerDown={(e) => trim(e, clip, edge)} />
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>,
            ];
          })}
          <div className="playhead" style={{ left: LABEL_WIDTH + time * zoom }} />
        </div>
      </div>
    </section>
  );
}
