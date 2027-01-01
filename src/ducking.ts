// Musik mengecil saat ada suara bicara. "Bicara" di sini berarti suara klip lain
// (bukan musik atau efek) yang lebih keras dari ambang.
import { fadeLevel } from "./render.ts";
import type { Doc, TrackKind } from "./types.ts";

export const LEVEL_STEP = 0.05; // detik per nilai tingkat suara
export const DUCK_GAIN = 0.25;
const THRESHOLD_DB = -35;
const ATTACK = 0.25;
const RELEASE = 0.4;
const MERGE_GAP = ATTACK + RELEASE + LEVEL_STEP;
const SPEECH_TRACKS: TrackKind[] = ["video", "overlay", "audio", "voiceover"];

/** Tingkat suara (dBFS) tiap LEVEL_STEP detik, per path file. */
export type Levels = Record<string, number[]>;

/** Klip yang suaranya dianggap bicara. */
export function speechClips(doc: Doc) {
  return doc.tracks
    .filter((t) => SPEECH_TRACKS.includes(t.kind) && !t.muted)
    .flatMap((t) => t.clips)
    .flatMap((clip) => {
      const media = doc.media.find((m) => m.id === clip.mediaId);
      return media?.hasAudio && !clip.muted && !clip.freeze && clip.volume > 0 ? [{ clip, media }] : [];
    });
}

export function speechIntervals(doc: Doc, levels: Levels): [number, number][] {
  const marks: [number, number][] = [];
  for (const { clip, media } of speechClips(doc)) {
    const values = levels[media.path];
    if (!values) continue;
    for (let offset = 0; offset < clip.duration; offset += LEVEL_STEP) {
      const db = values[Math.floor((clip.in + offset * clip.speed) / LEVEL_STEP)];
      const gain = clip.volume * fadeLevel(clip, offset);
      if (db !== undefined && gain > 0 && db + 20 * Math.log10(gain) > THRESHOLD_DB) {
        marks.push([clip.start + offset, clip.start + Math.min(offset + LEVEL_STEP, clip.duration)]);
      }
    }
  }
  marks.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [from, to] of marks) {
    const last = merged.at(-1);
    if (last && from - last[1] < MERGE_GAP) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

/** Titik-titik [detik, penguatan]; di antaranya naik turun lurus. */
export function duckEnvelope(intervals: [number, number][]): [number, number][] {
  return intervals.flatMap(([from, to]) => [
    [from - ATTACK, 1],
    [from, DUCK_GAIN],
    [to, DUCK_GAIN],
    [to + RELEASE, 1],
  ] as [number, number][]);
}

export function gainAt(points: [number, number][], time: number): number {
  const next = points.findIndex(([t]) => t >= time);
  if (next === -1) return 1;
  if (next === 0) return points[0][0] === time ? points[0][1] : 1;
  const [t0, g0] = points[next - 1];
  const [t1, g1] = points[next];
  return t1 === t0 ? g1 : g0 + ((g1 - g0) * (time - t0)) / (t1 - t0);
}
