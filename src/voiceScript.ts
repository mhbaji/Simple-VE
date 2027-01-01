// Waktu kata untuk naskah voice over: teks dari naskah, waktunya dari speech to text.
import { groupWords } from "./transcript.ts";
import type { VoiceAudio, Word } from "./types";

export function scriptWords(text: string, heard: Word[], duration: number): Word[] {
  const words = text.split(/\s+/).filter(Boolean);
  const length = (list: string[]) => list.reduce((sum, w) => sum + w.length, 0);
  if (heard.length === words.length) return words.map((w, i) => ({ ...heard[i], text: w }));
  // Jumlah kata beda (angka, singkatan): petakan menurut posisi huruf.
  const marks: [number, number][] = [[0, heard[0]?.start ?? 0]];
  const heardLength = length(heard.map((w) => w.text));
  let passed = 0;
  for (const w of heard) marks.push([(passed += w.text.length) / heardLength, w.end]);
  if (!heard.length) marks.push([1, duration]);
  const at = (share: number) => {
    const i = Math.max(1, marks.findIndex(([s]) => s >= share - 1e-9));
    const [[s0, t0], [s1, t1]] = [marks[i - 1], marks[i]];
    return t0 + ((t1 - t0) * (share - s0)) / (s1 - s0 || 1);
  };
  const total = length(words);
  let done = 0;
  return words.map((w) => {
    const start = at(done / total);
    done += w.length;
    return { text: w, start, end: at(done / total) };
  });
}

/** Baris caption untuk satu bagian, waktunya dari awal bagian itu. */
export const scriptCaptions = (audio: VoiceAudio) =>
  groupWords(scriptWords(audio.text, audio.words, audio.duration)).map((line) => ({
    ...line,
    end: Math.min(line.end, audio.duration),
  }));
