import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { setGain } from "../audio";
import { duckEnvelope, gainAt, speechIntervals } from "../ducking";
import { timecode } from "../format";
import { clipToEnd, cssFilter, fadeLevel, place, rotatedSize } from "../render";
import { docDuration, videoTrack } from "../state/commands";
import { cacheKey, useStore } from "../state/store";
import type { Clip, Media } from "../types";
import { CaptionOverlay } from "./CaptionOverlay";
import { Layers } from "./Layers";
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

export function Preview({ onThumbnail }: { onThumbnail: () => void }) {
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
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [playing, track, duration, seekId]);

  /** Latar blur: gambar yang sama diperbesar menutupi bingkai. */
  const drawBackground = () => {
    const el = video.current;
    const target = canvas.current;
    if (!el || !target || !clip || !media || clip.background !== "blur" || el.readyState < 2) return;
    const ctx = target.getContext("2d")!;
    const source = rotatedSize(media, clip.rotate);
    const { crop } = clip;
    const cw = source.width * (1 - crop.left - crop.right);
    const ch = source.height * (1 - crop.top - crop.bottom);
    const scale = Math.max(target.width / cw, target.height / ch);
    const fullW = source.width * scale;
    const fullH = source.height * scale;
    const left = (target.width - cw * scale) / 2 - crop.left * fullW;
    const top = (target.height - ch * scale) / 2 - crop.top * fullH;
    const turned = clip.rotate % 180 !== 0;
    const [w, h] = turned ? [fullH, fullW] : [fullW, fullH];
    ctx.save();
    ctx.translate(left + fullW / 2, top + fullH / 2);
    ctx.scale(clip.flip ? -1 : 1, 1);
    ctx.rotate((clip.rotate * Math.PI) / 180);
    ctx.drawImage(el, -w / 2, -h / 2, w, h);
    ctx.restore();
  };

  useEffect(() => {
    drawBackground();
    const el = video.current;
    if (el && clip) setGain(el, track.muted || clip.muted || clip.freeze ? 0 : clip.volume * fadeLevel(clip, offset));
  });

  const picture = clip && media && size.width ? place(size, media, clip) : null;
  let full = { left: 0, top: 0, width: 0, height: 0 };
  if (picture && clip) {
    const { crop } = clip;
    const width = picture.width / (1 - crop.left - crop.right);
    const height = picture.height / (1 - crop.top - crop.bottom);
    full = { left: -crop.left * width, top: -crop.top * height, width, height };
  }
  const turned = !!clip && clip.rotate % 180 !== 0;

  let message = "";
  if (!track.clips.length) message = duration ? "" : "Impor video lalu tambahkan ke timeline.";
  else if (missing) message = `File tidak ditemukan:\n${media!.path}`;
  else if (clip && !src) message = "Menyiapkan preview…";

  const n = settings.gridSize;
  const envelope = useMemo(() => duckEnvelope(speechIntervals(doc, levels)), [doc, levels]);
  // Suara overlay dikeluarkan oleh elemen videonya sendiri di <Layers>.
  const audible = doc.tracks
    .filter((t) => t.kind !== "video" && t.kind !== "overlay" && !t.muted)
    .flatMap((t) => t.clips.map((c) => ({ music: t.kind === "music", clip: t.kind === "music" ? clipToEnd(c, duration) : c })))
    .filter(({ clip }) => time >= clip.start && time < end(clip));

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
      </div>
      <div className="stage">
        <div ref={frame} className={`frame ${doc.ratio === "9:16" ? "tall" : "wide"}`}>
          <div className="layer" style={{
            background: clip?.background === "color" ? clip.color : "#000",
            opacity: clip ? fadeLevel(clip, offset) : 0,
            visibility: track.hidden || !clip || (!playing && time > videoEnd + 0.001) ? "hidden" : "visible",
          }}>
            {clip?.background === "blur" && (
              <canvas ref={canvas} className="blur-bg"
                width={doc.ratio === "9:16" ? 90 : 160} height={doc.ratio === "9:16" ? 160 : 90}
                style={{ filter: `blur(${size.width * 0.03}px) ${cssFilter(clip.adjust) ?? ""}` }} />
            )}
            <div className="picture" style={picture ? { ...picture, filter: cssFilter(clip?.adjust) } : { display: "none" }}>
              <div style={{ position: "absolute", ...full }}>
                {src && (
                  <video ref={video} src={src} preload="auto" crossOrigin="anonymous"
                    style={{
                      width: turned ? full.height : full.width,
                      height: turned ? full.width : full.height,
                      transform: `translate(-50%, -50%) scaleX(${clip?.flip ? -1 : 1}) rotate(${clip?.rotate ?? 0}deg)`,
                    }}
                    onLoadedMetadata={sync}
                    onLoadedData={drawBackground}
                    onSeeked={drawBackground}
                    onError={() => {
                      setPlaying(false);
                      if (media && !project.cache[cacheKey(media)]?.proxy) requestProxy(media);
                    }} />
                )}
              </div>
            </div>
          </div>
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
      {audible.map(({ music, clip }) => {
        const source = doc.media.find((m) => m.id === clip.mediaId);
        const level = music && clip.duck ? gainAt(envelope, time) : 1;
        return source && <AudioClip key={clip.id} clip={clip} media={source} level={level} />;
      })}
    </main>
  );
}
