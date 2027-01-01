export interface Cue {
  start: number;
  end: number;
  text: string;
}

const TIME = /(\d+):(\d\d):(\d\d)[,.](\d{1,3})\s*-->\s*(\d+):(\d\d):(\d\d)[,.](\d{1,3})/;

const seconds = (h: string, m: string, s: string, ms: string) => +h * 3600 + +m * 60 + +s + +ms.padEnd(3, "0") / 1000;

/** Baca SRT. Tag gaya (<i>, {\an8}) dibuang; gayanya diatur di aplikasi. */
export function parseSrt(content: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of content.replace(/^﻿/, "").split(/\r?\n[ \t]*\r?\n/)) {
    const lines = block.split(/\r?\n/);
    const at = lines.findIndex((l) => TIME.test(l));
    if (at < 0) continue;
    const m = lines[at].match(TIME)!;
    const text = lines.slice(at + 1).join("\n").replace(/<[^>]*>|\{\\[^}]*\}/g, "").trim();
    const start = seconds(m[1], m[2], m[3], m[4]);
    const end = seconds(m[5], m[6], m[7], m[8]);
    if (text && end > start) cues.push({ start, end, text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

function stamp(value: number): string {
  const total = Math.round(value * 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(total / 3600000);
  const m = Math.floor(total / 60000) % 60;
  const s = Math.floor(total / 1000) % 60;
  return `${two(h)}:${two(m)}:${two(s)},${String(total % 1000).padStart(3, "0")}`;
}

export function formatSrt(cues: Cue[]): string {
  return cues
    .map((c, i) => `${i + 1}\r\n${stamp(c.start)} --> ${stamp(c.end)}\r\n${c.text.replace(/\r?\n\s*(?=\r?\n)/g, "").replace(/\r?\n/g, "\r\n")}\r\n`)
    .join("\r\n");
}
