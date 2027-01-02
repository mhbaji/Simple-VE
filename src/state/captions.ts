// Urusan caption yang murni data: urutan, caption aktif, dan mengikuti audionya.
import type { CaptionStyle, Clip, Doc, TextStyle, Word } from "../types";

export const defaultCaptionStyle = (): CaptionStyle => ({
  font: "Segoe UI",
  size: 30,
  color: "#ffffff",
  bold: true,
  background: false,
  backgroundColor: "#101216",
  y: 0.3,
  highlight: true,
  highlightColor: "#f2a33c",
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
  doc.tracks.flatMap((t) => t.clips.filter((c) => c.caption !== undefined)).sort((a, b) => a.start - b.start);

/** Hanya satu caption tampil: yang mulainya paling akhir. `clips` harus terurut. */
export const activeCaption = <T extends { start: number; duration: number }>(clips: T[], time: number): T | undefined =>
  [...clips].reverse().find((c) => time >= c.start && time < c.start + c.duration);

const MIN_CAPTION = 0.1;

export const splitWords = (text: string) => text.split(/\s+/).filter(Boolean);
export const joinWords = (words: Word[]) => words.map((w) => w.text).join(" ");

/** Geser waktu kata sejauh `delta` detik (awal klip digeser ke arah sebaliknya). */
export const shiftWords = (words: Word[], delta: number): Word[] =>
  words.map((w) => ({ ...w, start: Math.max(0, w.start + delta), end: Math.max(0, w.end + delta) }));

/** Nomor kata yang sedang diucapkan pada `offset` detik; -1 jika caption tanpa waktu kata. */
export function highlightWord(clip: Clip, offset: number): number {
  const text = splitWords(clip.caption ?? "");
  if (!clip.words?.length || !text.length) return -1;
  if (text.length === clip.words.length) {
    return Math.max(0, clip.words.filter((w) => w.start <= offset + 1e-6).length - 1);
  }
  // Jumlah kata sudah diubah: bagi durasi menurut panjang huruf.
  const total = text.reduce((sum, w) => sum + w.length, 0);
  let passed = 0;
  const index = text.findIndex((w) => (passed += w.length) / total > offset / clip.duration);
  return index < 0 ? text.length - 1 : index;
}

/** Rentang waktu caption di susunan klip yang baru; null jika rekamannya sudah dibuang. */
function moved(
  caption: { start: number; duration: number },
  before: Clip[],
  after: Clip[],
  min = MIN_CAPTION,
): [number, number] | null {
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
  return best && best[1] - best[0] >= min ? best : null;
}

/** Klip suara bicara (musik dan efek tidak diikuti) per baris audio. */
const speechRows = (doc: Doc) =>
  doc.tracks
    .filter((t) => t.kind === "audio")
    .map((t) => ({ muted: t.muted, clips: t.clips.filter((c) => !c.role) }));

const mainClips = (doc: Doc) => doc.tracks.find((t) => t.main)!.clips;

/**
 * Klip yang diikuti caption ini: voice over bagian naskahnya, atau suara yang paling
 * banyak terdengar selama caption tampil. Tanpa suara sama sekali, ikut gambar utama.
 */
function anchor(doc: Doc, rows: ReturnType<typeof speechRows>, caption: Clip): { clips: Clip[]; audio: boolean } {
  if (caption.part) {
    const voice = rows.flatMap((r) => r.clips).filter((c) => c.part === caption.part);
    if (voice.length) return { clips: voice, audio: true };
  }
  const end = caption.start + caption.duration;
  const overlap = (c: Clip) => Math.max(0, Math.min(end, c.start + c.duration) - Math.max(caption.start, c.start));
  let best: Clip[] | undefined;
  let top: [number, number] = [0, 0];
  for (const row of rows) {
    // yang terdengar didahulukan; yang dibisukan tetap diikuti jika hanya itu
    const heard = row.muted ? 0 : row.clips.reduce((sum, c) => sum + (c.muted ? 0 : overlap(c) * c.volume), 0);
    const covered = row.clips.reduce((sum, c) => sum + overlap(c), 0);
    if (covered > 1e-6 && (heard > top[0] + 1e-6 || (heard >= top[0] - 1e-6 && covered > top[1] + 1e-6))) {
      best = row.clips;
      top = [heard, covered];
    }
  }
  return best ? { clips: best, audio: true } : { clips: mainClips(doc), audio: false };
}

/** Hitung ulang waktu caption setelah audionya dipotong, digeser, diubah, atau dihapus. */
export function followAudio(previous: Doc, next: Doc): Doc {
  const oldRows = speechRows(previous);
  // Tujuan pencarian termasuk musik: mengubah suara jadi musik tidak menghapus captionnya.
  const newAudio = next.tracks.filter((t) => t.kind === "audio").flatMap((t) => t.clips);
  const timing = (clips: Clip[]) =>
    JSON.stringify(clips.map((c) => [c.id, c.mediaId, c.start, c.in, c.duration, c.speed]).sort());
  if (
    timing(previous.tracks.filter((t) => t.kind === "audio").flatMap((t) => t.clips)) === timing(newAudio) &&
    timing(mainClips(previous)) === timing(mainClips(next))
  ) return next;

  // Hanya caption yang waktunya belum diatur oleh perintah ini sendiri.
  const known = new Map(captionClips(previous).map((c) => [c.id, c]));
  let changed = false;
  const tracks = next.tracks.map((track) => {
    if (track.kind !== "visual" || track.locked || !track.clips.some((c) => c.caption !== undefined)) return track;
    const clips = track.clips.flatMap((caption) => {
      const old = known.get(caption.id);
      if (caption.caption === undefined || !old || old.start !== caption.start || old.duration !== caption.duration) {
        return [caption];
      }
      const { clips: before, audio } = anchor(previous, oldRows, caption);
      const after = audio ? newAudio : mainClips(next);
      const range = moved(caption, before, after);
      if (!range) return [];
      const [start, end] = range;
      if (Math.abs(start - caption.start) < 1e-6 && Math.abs(end - start - caption.duration) < 1e-6) return [caption];
      const timed: Clip = { ...caption, start, duration: end - start };
      if (!caption.words) return [timed];
      // Tiap kata dipetakan sendiri; kata yang rekamannya dibuang ikut hilang.
      const words = caption.words.flatMap((w) => {
        const at = { start: caption.start + w.start, duration: Math.max(0.01, w.end - w.start) };
        const to = moved(at, before, after, 0.001);
        if (!to || to[1] <= start || to[0] >= end) return [];
        return [{ text: w.text, start: Math.max(0, to[0] - start), end: Math.min(end, to[1]) - start }];
      });
      words.sort((a, b) => a.start - b.start);
      const untouched = caption.caption === joinWords(caption.words);
      if (untouched && !words.length) return [];
      return [{ ...timed, words, caption: untouched ? joinWords(words) : caption.caption }];
    });
    if (clips.length === track.clips.length && clips.every((c, i) => c === track.clips[i])) return track;
    changed = true;
    return { ...track, clips };
  });
  return changed ? { ...next, tracks } : next;
}
