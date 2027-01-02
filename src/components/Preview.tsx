import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { setGain } from "../audio";
import { duckEnvelope, gainAt, speechIntervals } from "../ducking";
import { timecode } from "../format";
import { clipToEnd, fadeLevel, transition } from "../render";
import { docDuration, videoTrack } from "../state/commands";
import { cacheKey, useStore } from "../state/store";
import { partnerOf } from "../state/tracks";
import type { Clip, Media } from "../types";
import { CaptionOverlay } from "./CaptionOverlay";
import { Layers } from "./Layers";
import { drawCover, Picture } from "./Picture";
import { TailLayer } from "./TailLayer";
import { useFollow, useSource } from "./follow";
import { Icon } from "./Icon";

const end = (c: Clip) => c.start + c.duration;

/** Satu klip audio di luar track video, mengikuti posisi playhead. */
function AudioClip({ clip, media, level }: { clip: Clip; media: Media; level: number }) {
  const src = useSource(media);
  const ref = useRef<HTMLAudioElement>(null);
  useFollow(ref, clip, level, src);
  return src ? <audio ref={ref} src={src} crossOrigin="anonymous" preload="auto" /> : null;
}

interface Props {
  onThumbnail: () => void;
  /** Sedang berada di jendela sendiri. */
  detached: boolean;
  onDetach: () => void;
}

/** Jendela tempat elemen ini tampil: bisa jendela utama atau jendela preview. */
const windowOf = (el: Element) => el.ownerDocument.defaultView as Window & typeof globalThis;

export function Preview({ onThumbnail, detached, onDetach }: Props) {
  const project = useStore((s) => s.open)!;
  const settings = useStore((s) => s.settings)!;
  const levels = useStore((s) => s.levels);
  const time = useStore((s) => s.time);
  const seekId = useStore((s) => s.seekId);
  const playing = useStore((s) => s.playing);
  const { dispatch, togglePlay, setPlaying, requestProxy } = useStore.getState();
  const [grid, setGrid] = useState(false);
  const [safe, setSafe] = useState(false);

  const { doc } = project.history;
  const track = videoTrack(doc);
  const duration = docDuration(doc);
  const videoEnd = track.clips.length ? end(track.clips.at(-1)!) : 0;
  // Setelah video habis tapi audio masih ada, layar hitam.
  const clip =
    track.clips.find((c) => time < end(c)) ?? (time >= duration - 0.001 ? track.clips.at(-1) : undefined);
  const media = clip && doc.media.find((m) => m.id === clip.mediaId);
  const missing = !!media && project.missing.includes(media.path);
  const src = useSource(media);
  const offset = clip ? Math.max(0, Math.min(time - clip.start, clip.duration)) : 0;

  const frame = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  /** Id klip yang posisinya sudah dipasang di elemen video. */
  const ready = useRef<string | null>(null);

  useLayoutEffect(() => {
    const el = frame.current!;
    const { ResizeObserver } = windowOf(el);
    const observer = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /** Samakan elemen video dengan posisi di timeline. */
  const sync = useCallback(() => {
    const el = video.current;
    if (!el || !clip || el.readyState < 1) return;
    const { time, playing } = useStore.getState();
    const inside = Math.max(0, Math.min(time - clip.start, clip.duration - 0.001));
    const target = clip.freeze ? clip.in : clip.in + inside * clip.speed;
    el.playbackRate = clip.speed;
    // Potongan yang bersambung di file yang sama tidak perlu digeser (hindari tersendat).
    if (!(playing && !el.paused && Math.abs(el.currentTime - target) < 0.08)) el.currentTime = target;
    ready.current = clip.id;
    if (playing && !clip.freeze) el.play().catch(() => useStore.getState().setPlaying(false));
    else el.pause();
  }, [clip?.id, clip?.start, clip?.in, clip?.duration, clip?.speed, clip?.freeze]);

  useEffect(() => {
    ready.current = null;
    sync();
  }, [sync, src, seekId, playing]);

  useEffect(() => {
    if (!playing) return;
    // Jam jendela yang terlihat: jendela utama bisa sedang dikecilkan.
    const win = windowOf(frame.current!);
    let frameId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const passed = (now - last) / 1000;
      last = now;
      const { time, seekId } = useStore.getState();
      const el = video.current;
      const current = track.clips.find((c) => time < end(c));
      /** Pindah ke batas klip; pemutar disamakan ulang. */
      const jump = (to: number) => {
        ready.current = null;
        useStore.setState({ time: Math.min(to, duration), seekId: seekId + 1, playing: to < duration - 0.001 });
      };
      if (current && !current.freeze) {
        if (el && ready.current === current.id && !el.seeking) {
          const inside = (el.currentTime - current.in) / current.speed;
          if (el.ended || inside >= current.duration - 0.02) return jump(end(current));
          useStore.setState({ time: current.start + Math.max(0, inside) });
        }
      } else {
        // Freeze frame dan bagian tanpa video memakai jam.
        const next = time + passed;
        if (current && next >= end(current)) return jump(end(current));
        if (next >= duration) return jump(duration);
        useStore.setState({ time: next });
      }
      frameId = win.requestAnimationFrame(tick);
    };
    frameId = win.requestAnimationFrame(tick);
    return () => win.cancelAnimationFrame(frameId);
  }, [playing, track, duration, seekId]);

  const drawBackground = () => drawCover(video.current, canvas.current, clip, media);

  // Suara pasangan yang masih dari file yang sama dikeluarkan oleh videonya sendiri,
  // supaya bibir dan suara tetap pas.
  const partner = clip && partnerOf(doc, clip.id);
  const joined = partner && partner.mediaId === clip!.mediaId ? partner : undefined;
  const sound = joined ?? clip;
  const soundMuted = !!joined && doc.tracks.some((t) => t.muted && t.clips.includes(joined));

  useEffect(() => {
    drawBackground();
    const el = video.current;
    if (el && clip && sound) {
      setGain(el, track.muted || soundMuted || sound.muted || clip.freeze ? 0 : sound.volume * fadeLevel(sound, offset));
    }
  });

  // Cross dissolve: klip ini muncul di atas lanjutan klip sebelumnya.
  const index = clip ? track.clips.indexOf(clip) : -1;
  const own = transition(doc, track.clips, index);
  const mix = own && offset < own.length ? offset / own.length : 1;
  // Siapkan lapisan bawah satu detik sebelum transisi berikutnya.
  const next = clip && clip.start + clip.duration - time < 1 ? transition(doc, track.clips, index + 1) : null;
  const under = own && offset < own.length ? own : next;
  const underMedia = under && doc.media.find((m) => m.id === under.from.mediaId);

  let message = "";
  if (!track.clips.length) message = duration ? "" : "Impor video lalu tambahkan ke timeline.";
  else if (missing) message = `File tidak ditemukan:\n${media!.path}`;
  else if (clip && !src) message = "Menyiapkan preview…";

  const n = settings.gridSize;
  const envelope = useMemo(() => duckEnvelope(speechIntervals(doc, levels)), [doc, levels]);
  // Suara klip di baris gambar dikeluarkan oleh elemen videonya sendiri di <Layers>.
  const audible = doc.tracks
    .filter((t) => t.kind === "audio" && !t.muted)
    .flatMap((t) => t.clips)
    .filter((c) => c.id !== joined?.id)
    .map((c) => (c.role === "music" ? clipToEnd(c, duration) : c))
    .filter((c) => time >= c.start && time < end(c));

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
        <button onClick={onThumbnail} disabled={!duration}>Thumbnail</button>
        <button onClick={onDetach} title={detached ? "Taruh kembali di jendela utama" : "Buka di jendela sendiri"}>
          {detached ? "Kembalikan" : "Lepas"}
        </button>
      </div>
      <div className="stage">
        <div ref={frame} className={`frame ${doc.ratio === "9:16" ? "tall" : "wide"}`}>
          {under && underMedia && !track.hidden && (
            <TailLayer key={under.from.id} clip={under.from} media={underMedia} size={size} ratio={doc.ratio}
              visible={under === own} />
          )}
          <Picture clip={clip} media={media} size={size} ratio={doc.ratio} src={src} video={video} canvas={canvas}
            style={{
              opacity: clip ? fadeLevel(clip, offset) * mix : 0,
              visibility: track.hidden || !clip || (!playing && time > videoEnd + 0.001) ? "hidden" : "visible",
            }}
            events={{
              onLoadedMetadata: sync,
              onLoadedData: drawBackground,
              onSeeked: drawBackground,
              onError: () => {
                setPlaying(false);
                if (media && !project.cache[cacheKey(media)]?.proxy) requestProxy(media);
              },
            }} />
          <Layers size={size} grid={grid} />
          <CaptionOverlay size={size} />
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
        <button className="play" aria-label={playing ? "Jeda" : "Putar"} title="Putar / jeda (Spasi)"
          disabled={!duration} onClick={togglePlay}>
          <Icon name={playing ? "pause" : "play"} />
        </button>
        <span className="time">{timecode(time)} / {timecode(duration)}</span>
      </div>
      {audible.map((clip) => {
        const source = doc.media.find((m) => m.id === clip.mediaId);
        const level = clip.role === "music" && clip.duck ? gainAt(envelope, time) : 1;
        return source && <AudioClip key={clip.id} clip={clip} media={source} level={level} />;
      })}
    </main>
  );
}
