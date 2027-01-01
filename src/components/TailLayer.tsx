import { useEffect, useRef } from "react";
import { useStore } from "../state/store";
import type { Clip, Media } from "../types";
import { drawCover, Picture } from "./Picture";
import { useSource } from "./follow";

interface Props {
  /** Klip sebelumnya yang dilanjutkan; `start` = awal klip berikutnya. */
  clip: Clip;
  media: Media;
  size: { width: number; height: number };
  ratio: "9:16" | "16:9";
  visible: boolean;
}

/** Lapisan bawah saat cross dissolve. Dipasang sedikit lebih awal supaya sudah siap. */
export function TailLayer({ clip, media, size, ratio, visible }: Props) {
  const time = useStore((s) => s.time);
  const playing = useStore((s) => s.playing);
  const src = useSource(media);
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  const sync = () => {
    const el = video.current;
    if (!el || el.readyState < 1) return;
    const passed = Math.max(0, time - clip.start);
    // Lewat akhir sumber: tahan frame terakhir (play() pada video yang habis mengulang dari awal).
    const last = Math.max(0, media.duration - 0.1);
    const target = clip.freeze ? clip.in : Math.min(clip.in + passed * clip.speed, last);
    el.playbackRate = clip.speed;
    if (Math.abs(el.currentTime - target) > (playing ? 0.2 : 0.03)) el.currentTime = target;
    const run = playing && visible && !clip.freeze && target < last;
    if (run && el.paused) el.play().catch(() => {});
    else if (!run && !el.paused) el.pause();
  };

  useEffect(() => {
    sync();
    drawCover(video.current, canvas.current, clip, media);
  });

  const draw = () => drawCover(video.current, canvas.current, clip, media);
  return (
    <Picture clip={clip} media={media} size={size} ratio={ratio} src={src} video={video} canvas={canvas}
      style={{ visibility: visible ? "visible" : "hidden" }}
      events={{ muted: true, onLoadedMetadata: sync, onLoadedData: draw, onSeeked: draw }} />
  );
}
