import { useState } from "react";
import type { PointerEvent } from "react";
import { short } from "../format";
import { docDuration } from "../state/commands";
import { useStore } from "../state/store";
import type { Clip, Track, TrackKind } from "../types";
import { Icon } from "./Icon";

const LABELS: Record<TrackKind, string> = {
  overlay: "Overlay",
  video: "Video",
  caption: "Caption",
  voiceover: "Voice over",
  music: "Musik",
  sfx: "Efek suara",
};

const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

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

export function Timeline() {
  const project = useStore((s) => s.open)!;
  const time = useStore((s) => s.time);
  const selected = useStore((s) => s.selected);
  const { dispatch, seek } = useStore.getState();
  const [zoom, setZoom] = useState(20); // piksel per detik
  const [moving, setMoving] = useState<{ id: string; dx: number } | null>(null);

  const { doc } = project.history;
  const duration = docDuration(doc);
  const width = Math.max(600, duration * zoom + 80);
  const step = STEPS.find((s) => s * zoom >= 70) ?? STEPS[STEPS.length - 1];
  const ticks = Array.from({ length: Math.ceil(width / zoom / step) }, (_, i) => i * step);

  const scrub = (e: PointerEvent<HTMLDivElement>) => {
    const left = e.currentTarget.getBoundingClientRect().left;
    const go = (x: number) => seek((x - left) / zoom);
    useStore.setState({ playing: false });
    go(e.clientX);
    drag(go, go);
  };

  const grab = (e: PointerEvent, track: Track, clip: Clip) => {
    e.stopPropagation();
    useStore.setState({ selected: clip.id });
    if (track.locked || track.kind !== "video") return;
    const startX = e.clientX;
    drag(
      (x) => setMoving({ id: clip.id, dx: x - startX }),
      (x) => {
        setMoving(null);
        if (Math.abs(x - startX) < 5) return;
        // Urutan baru ditentukan oleh posisi tengah klip yang digeser.
        const center = clip.start + clip.duration / 2 + (x - startX) / zoom;
        const toIndex = track.clips.filter(
          (c) => c.id !== clip.id && c.start + c.duration / 2 < center,
        ).length;
        dispatch({ type: "moveClip", clipId: clip.id, toIndex });
      },
    );
  };

  return (
    <section className="timeline" aria-label="Timeline">
      <div className="timeline-tools">
        <span className="muted">Seret klip untuk mengubah urutan.</span>
        <label className="zoom">
          Zoom timeline
          <input type="range" min={1} max={100} value={zoom} onChange={(e) => setZoom(+e.target.value)} />
        </label>
      </div>
      <div className="timeline-scroll">
        <div className="timeline-content" style={{ width: width + 160 }}>
          <div className="row ruler-row">
            <div className="track-label" />
            <div className="ruler" style={{ width }} onPointerDown={scrub}>
              {ticks.map((t) => (
                <span key={t} style={{ left: t * zoom }}>{short(t)}</span>
              ))}
            </div>
          </div>
          {doc.tracks.map((track) => (
            <div key={track.id} className={`row ${track.kind}`}>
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
              <div className={`lane ${track.hidden ? "off" : ""}`} style={{ width }} onPointerDown={scrub}>
                {track.clips.map((clip) => {
                  const name = doc.media.find((m) => m.id === clip.mediaId)?.name;
                  const dx = moving?.id === clip.id ? moving.dx : 0;
                  return (
                    <div key={clip.id} title={name}
                      className={`clip ${selected === clip.id ? "selected" : ""} ${dx ? "moving" : ""}`}
                      style={{ left: clip.start * zoom + dx, width: Math.max(2, clip.duration * zoom - 2) }}
                      onPointerDown={(e) => grab(e, track, clip)}>
                      {name}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="playhead" style={{ left: 158 + time * zoom }} />
        </div>
      </div>
    </section>
  );
}
