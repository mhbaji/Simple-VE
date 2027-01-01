// Urusan caption yang murni data: urutan, caption aktif, dan ikut potongan video.
import type { CaptionStyle, Clip, Doc, TextStyle } from "../types";

export const defaultCaptionStyle = (): CaptionStyle => ({
  font: "Segoe UI",
  size: 30,
  color: "#ffffff",
  bold: true,
  background: false,
  backgroundColor: "#101216",
  y: 0.3,
  burnIn: true,
});

export const captionTextStyle = (style: CaptionStyle, content: string): TextStyle => ({
  content,
  font: style.font,
  size: style.size,
  color: style.color,
  bold: style.bold,
  shadow: !style.background,
  background: style.background,
  backgroundColor: style.backgroundColor,
});

export const captionClips = (doc: Doc): Clip[] =>
  [...doc.tracks.find((t) => t.kind === "caption")!.clips].sort((a, b) => a.start - b.start);

/** Hanya satu caption tampil: yang mulainya paling akhir. `clips` harus terurut. */
export const activeCaption = (clips: Clip[], time: number): Clip | undefined =>
  [...clips].reverse().find((c) => time >= c.start && time < c.start + c.duration);

const MIN_CAPTION = 0.1;

/** Rentang waktu caption di susunan video baru; null jika rekamannya sudah dibuang. */
function moved(caption: Clip, before: Clip[], after: Clip[]): [number, number] | null {
  const from = caption.start;
  const to = caption.start + caption.duration;
  const old = new Set(before.map((c) => c.id));
  const ranges: [number, number][] = [];
  let covered = false;

  for (const clip of before) {
    const a = Math.max(from, clip.start);
    const b = Math.min(to, clip.start + clip.duration);
    if (b - a <= 1e-6) continue;
    covered = true;

    if (clip.freeze) {
      const now = after.find((c) => c.id === clip.id);
      if (!now) continue;
      const left = Math.min(a - clip.start, now.duration);
      const right = Math.min(b - clip.start, now.duration);
      if (right > left) ranges.push([now.start + left, now.start + right]);
      continue;
    }
    // bagian rekaman yang tertutup caption
    const srcA = clip.in + (a - clip.start) * clip.speed;
    const srcB = clip.in + (b - clip.start) * clip.speed;
    const find = (candidates: Clip[]) =>
      candidates.flatMap((c) => {
        if (c.freeze || c.mediaId !== clip.mediaId) return [];
        const x = Math.max(srcA, c.in);
        const y = Math.min(srcB, c.in + c.duration * c.speed);
        return y - x > 1e-6 ? [[c.start + (x - c.in) / c.speed, c.start + (y - c.in) / c.speed] as [number, number]] : [];
      });
    // klip yang sama dulu; klip baru hanya untuk sisa hasil split
    const same = find(after.filter((c) => c.id === clip.id));
    const fresh = find(after.filter((c) => !old.has(c.id)));
    const kept = same.reduce((sum, [x, y]) => sum + y - x, 0);
    ranges.push(...same);
    if (kept < (b - a) * (clip.speed / (after.find((c) => c.id === clip.id)?.speed ?? clip.speed)) - 1e-3) ranges.push(...fresh);
  }
  // Di luar video (misalnya setelah video habis) tidak ada yang perlu diikuti.
  if (!covered) return [from, to];

  ranges.sort((x, y) => x[0] - y[0]);
  const merged: [number, number][] = [];
  for (const [a, b] of ranges) {
    const last = merged.at(-1);
    if (last && a - last[1] < 0.05) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  // Jika potongannya terpisah jauh, ikuti bagian terpanjang.
  const best = merged.sort((x, y) => y[1] - y[0] - (x[1] - x[0]))[0];
  return best && best[1] - best[0] >= MIN_CAPTION ? best : null;
}

/** Hitung ulang waktu caption setelah klip video dipotong, digeser, atau diubah. */
export function followVideo(previous: Doc, next: Doc): Doc {
  const video = (d: Doc) => d.tracks.find((t) => t.kind === "video")!.clips;
  const before = video(previous);
  const after = video(next);
  const timing = (clips: Clip[]) => JSON.stringify(clips.map((c) => [c.id, c.mediaId, c.start, c.in, c.duration, c.speed]));
  if (before === after || !before.length || timing(before) === timing(after)) return next;

  let changed = false;
  const tracks = next.tracks.map((track) => {
    if (track.kind !== "caption" || track.locked || !track.clips.length) return track;
    const clips = track.clips.flatMap((caption) => {
      const range = moved(caption, before, after);
      if (!range) return [];
      const [start, end] = range;
      if (Math.abs(start - caption.start) < 1e-6 && Math.abs(end - start - caption.duration) < 1e-6) return [caption];
      return [{ ...caption, start, duration: end - start }];
    });
    if (clips.length === track.clips.length && clips.every((c, i) => c === track.clips[i])) return track;
    changed = true;
    return { ...track, clips };
  });
  return changed ? { ...next, tracks } : next;
}
