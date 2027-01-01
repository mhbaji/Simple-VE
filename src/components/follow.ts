import { convertFileSrc } from "@tauri-apps/api/core";
import { useEffect } from "react";
import type { RefObject } from "react";
import { setGain } from "../audio";
import { fadeLevel } from "../render";
import { cacheKey, useStore } from "../state/store";
import type { Clip, Media } from "../types";

/** File yang bisa ditampilkan WebView untuk sebuah media. */
export function useSource(media: Media | undefined): string | undefined {
  const project = useStore((s) => s.open)!;
  if (!media || project.missing.includes(media.path)) return undefined;
  const proxy = project.cache[cacheKey(media)]?.proxy;
  const file = proxy ?? (media.needsProxy ? undefined : media.path);
  return file && convertFileSrc(file);
}

/** Jaga elemen video/audio tambahan tetap mengikuti playhead. */
export function useFollow(ref: RefObject<HTMLMediaElement | null>, clip: Clip, level: number, src?: string) {
  const time = useStore((s) => s.time);
  const playing = useStore((s) => s.playing);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const target = clip.in + (time - clip.start) * clip.speed;
    el.playbackRate = clip.speed;
    setGain(el, clip.muted ? 0 : clip.volume * fadeLevel(clip, time - clip.start) * level);
    if (Math.abs(el.currentTime - target) > (playing ? 0.2 : 0.03)) el.currentTime = target;
    if (playing && el.paused) el.play().catch(() => {});
    else if (!playing && !el.paused) el.pause();
  }, [time, playing, clip, level, src]);
}
