// Susun kata hasil speech to text menjadi baris caption.
import type { Word } from "./types";

const MAX_CHARS = 36;
const MAX_SECONDS = 4;
const PAUSE = 0.6;
const TAIL = 0.2;

export function groupWords(words: Word[]) {
  const lines: Word[][] = [];
  for (const word of [...words].sort((a, b) => a.start - b.start)) {
    const line = lines.at(-1);
    const last = line?.at(-1);
    const chars = line ? line.reduce((sum, w) => sum + w.text.length + 1, 0) : 0;
    const full =
      !line || !last ||
      word.start - last.end > PAUSE ||
      /[.?!…]$/.test(last.text) ||
      (chars > 20 && /[,;:]$/.test(last.text)) ||
      chars + word.text.length > MAX_CHARS ||
      word.end - line[0].start > MAX_SECONDS;
    if (full) lines.push([word]);
    else line!.push(word);
  }
  // Jangan tinggalkan satu kata sendirian di ujung kalimat.
  for (let i = 1; i < lines.length; i++) {
    const previous = lines[i - 1];
    const last = previous.at(-1)!;
    if (lines[i].length === 1 && previous.length > 2 && !/[.?!…,;:]$/.test(last.text) && lines[i][0].start - last.end <= PAUSE) {
      lines[i].unshift(previous.pop()!);
    }
  }
  return lines.map((line, i) => {
    const start = line[0].start;
    const next = lines[i + 1]?.[0].start ?? Infinity;
    const end = Math.max(start + 0.2, Math.min(line.at(-1)!.end + TAIL, next));
    return {
      start,
      end,
      text: line.map((w) => w.text).join(" "),
      words: line.map((w) => ({ text: w.text, start: w.start - start, end: w.end - start })),
    };
  });
}
