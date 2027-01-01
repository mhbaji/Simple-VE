import { convertFileSrc } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { timecode } from "../format";
import { docDuration, videoTrack } from "../state/commands";
import { useStore } from "../state/store";
import { Icon } from "./Icon";

export function Preview() {
  const project = useStore((s) => s.open)!;
  const settings = useStore((s) => s.settings)!;
  const time = useStore((s) => s.time);
  const seekId = useStore((s) => s.seekId);
  const playing = useStore((s) => s.playing);
  const { dispatch, seek, setPlaying, requestProxy } = useStore.getState();
  const [grid, setGrid] = useState(false);
  const [safe, setSafe] = useState(false);

  const { doc } = project.history;
  const track = videoTrack(doc);
  const duration = docDuration(doc);
  const clip = track.clips.find((c) => time < c.start + c.duration) ?? track.clips.at(-1);
  const media = clip && doc.media.find((m) => m.id === clip.mediaId);
  const missing = !!media && project.missing.includes(media.id);
  const proxy = media && project.cache[media.id]?.proxy;
  const file = missing ? undefined : (proxy ?? (media && !media.needsProxy ? media.path : undefined));
  const src = file && convertFileSrc(file);

  const video = useRef<HTMLVideoElement>(null);
  /** Id klip yang posisinya sudah dipasang di elemen video. */
  const ready = useRef<string | null>(null);

  /** Samakan elemen video dengan posisi di timeline. */
  const sync = useCallback(() => {
    const el = video.current;
    if (!el || !clip || el.readyState < 1) return;
    const { time, playing } = useStore.getState();
    const offset = Math.max(0, Math.min(time - clip.start, clip.duration - 0.001));
    el.currentTime = clip.in + offset;
    ready.current = clip.id;
    if (playing) el.play().catch(() => useStore.getState().setPlaying(false));
    else el.pause();
  }, [clip?.id, clip?.start, clip?.in, clip?.duration]);

  useEffect(() => {
    ready.current = null;
    sync();
  }, [sync, src, seekId, playing]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const el = video.current;
      if (el && clip && ready.current === clip.id && !el.seeking) {
        const offset = el.currentTime - clip.in;
        if (el.ended || offset >= clip.duration - 0.02) {
          const next = track.clips[track.clips.indexOf(clip) + 1];
          ready.current = null;
          if (next) useStore.setState({ time: next.start, seekId: useStore.getState().seekId + 1 });
          else useStore.setState({ time: clip.start + clip.duration, playing: false });
          return;
        }
        useStore.setState({ time: clip.start + Math.max(0, offset) });
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, clip, track, seekId]);

  const toggle = () => {
    if (!playing && time >= duration - 0.05) seek(0);
    setPlaying(!playing);
  };

  let message = "";
  if (!clip) message = "Impor video lalu tambahkan ke timeline.";
  else if (missing) message = `File tidak ditemukan:\n${media!.path}`;
  else if (!src) message = "Menyiapkan preview…";

  const n = settings.gridSize;
  return (
    <main className="preview">
      <div className="toolbar">
        {(["9:16", "16:9"] as const).map((r) => (
          <button key={r} aria-pressed={doc.ratio === r} onClick={() => dispatch({ type: "setRatio", ratio: r })}>
            {r}
          </button>
        ))}
        <button aria-pressed={grid} onClick={() => setGrid(!grid)}>Grid</button>
        <button aria-pressed={safe} onClick={() => setSafe(!safe)} disabled={doc.ratio !== "9:16"}
          title="Panduan area aman untuk 9:16">Area aman</button>
      </div>
      <div className="stage">
        <div className={`frame ${doc.ratio === "9:16" ? "tall" : "wide"}`}>
          {src && (
            <video ref={video} src={src} preload="auto" muted={track.muted}
              style={{ visibility: track.hidden ? "hidden" : "visible" }}
              onLoadedMetadata={sync}
              onError={() => {
                setPlaying(false);
                if (media && !proxy) requestProxy(media);
              }} />
          )}
          {message && <p className="frame-message">{message}</p>}
          {grid && (
            <>
              <div className="grid" style={{ backgroundSize: `${100 / n}% ${100 / n}%` }} />
              <div className="center-lines" />
            </>
          )}
          {safe && doc.ratio === "9:16" && <div className="safe-area" />}
        </div>
      </div>
      <div className="transport">
        <button className="play" aria-label={playing ? "Jeda" : "Putar"} disabled={!src} onClick={toggle}>
          <Icon name={playing ? "pause" : "play"} />
        </button>
        <span className="time">{timecode(time)} / {timecode(duration)}</span>
      </div>
    </main>
  );
}
