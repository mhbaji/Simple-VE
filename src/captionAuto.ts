// Auto caption bertahap: hanya bagian audio yang belum pernah didengarkan yang diproses,
// supaya caption yang sudah diperbaiki tidak dibuat ulang.
// Semua dicatat dalam waktu file sumber, jadi memotong atau menggeser klip tidak berpengaruh.
import { speechClips } from "./ducking.ts";
import { groupWords } from "./transcript.ts";
import type { Doc, Word } from "./types.ts";

/** Per id media: bagian file sumber (detik) yang sudah didengarkan. */
export type Heard = Record<string, [number, number][]>;

export interface Part {
  mediaId: string;
  path: string;
  /** Bagian di file sumber. */
  from: number;
  to: number;
  /** Posisinya di timeline saat diminta. */
  start: number;
  speed: number;
}

/** Potongan lebih pendek dari ini (detik di timeline) tidak layak didengarkan sendiri. */
const MIN_PART = 0.5;

export function addHeard(heard: Heard, parts: Part[]): Heard {
  const out: Heard = { ...heard };
  for (const { mediaId, from, to } of parts) {
    const ranges = [...(out[mediaId] ?? []), [from, to] as [number, number]].sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const [a, b] of ranges) {
      const last = merged.at(-1);
      if (last && a <= last[1] + 0.05) last[1] = Math.max(last[1], b);
      else merged.push([a, b]);
    }
    out[mediaId] = merged;
  }
  return out;
}

/** Bagian audio aktif yang belum pernah didengarkan. */
export function pendingParts(doc: Doc, heard: Heard): Part[] {
  let seen = heard;
  const parts: Part[] = [];
  for (const { clip, media } of speechClips(doc)) {
    const end = clip.in + clip.duration * clip.speed;
    const gaps: [number, number][] = [];
    let at = clip.in;
    for (const [a, b] of seen[media.id] ?? []) {
      if (b <= at || a >= end) continue;
      if (a > at) gaps.push([at, a]);
      at = b;
    }
    if (at < end) gaps.push([at, end]);
    const added = gaps
      .filter(([a, b]) => (b - a) / clip.speed >= MIN_PART)
      .map(([from, to]) => ({
        mediaId: media.id, path: media.path, from, to, speed: clip.speed, start: clip.start + (from - clip.in) / clip.speed,
      }));
    parts.push(...added);
    seen = addHeard(seen, added);
  }
  return parts;
}

interface SourceWord extends Word {
  mediaId: string;
}

/** Waktu kata dari timeline saat diminta ke waktu file sumber. */
export function toSource(words: Word[], parts: Part[]): SourceWord[] {
  return words.flatMap((w) => {
    const middle = (w.start + w.end) / 2;
    const p = parts.find((p) => middle >= p.start && middle < p.start + (p.to - p.from) / p.speed);
    const at = (t: number) => p!.from + (t - p!.start) * p!.speed;
    return p ? [{ text: w.text, mediaId: p.mediaId, start: at(w.start), end: at(w.end) }] : [];
  });
}

/**
 * Baris caption menurut susunan timeline sekarang. Kata dari audio yang sudah dibuang
 * dilewati, begitu juga baris yang tempatnya sudah ada captionnya.
 */
export function newLines(doc: Doc, words: SourceWord[]) {
  const clips = speechClips(doc);
  const placed = words.flatMap((w) => {
    const middle = (w.start + w.end) / 2;
    const found = clips.find(({ clip, media }) =>
      media.id === w.mediaId && middle >= clip.in && middle < clip.in + clip.duration * clip.speed);
    if (!found) return [];
    const at = (t: number) => found.clip.start + Math.max(0, t - found.clip.in) / found.clip.speed;
    return [{ text: w.text, start: at(w.start), end: at(w.end) }];
  });
  const taken = doc.tracks.flatMap((t) => t.clips).filter((c) => c.caption !== undefined);
  return groupWords(placed.sort((a, b) => a.start - b.start)).filter((line) => {
    const covered = taken.reduce(
      (sum, c) => sum + Math.max(0, Math.min(line.end, c.start + c.duration) - Math.max(line.start, c.start)), 0);
    return covered < (line.end - line.start) / 2;
  });
}
