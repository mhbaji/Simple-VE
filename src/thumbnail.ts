// Satu frame timeline dirender lewat jalur ekspor yang sama, jadi crop, warna,
// overlay, dan kotak blur pasti ikut.
import { buildPlan, transition } from "./render.ts";
import type { RenderPlan, TextRenderer } from "./render.ts";
import type { Clip, Doc, Ratio } from "./types.ts";

const FRAME = 1 / 30;

/** Timeline berisi satu frame saja: keadaan pada detik `time`. */
export function stillDoc(doc: Doc, time: number): Doc {
  const at = (c: Clip) => time >= c.start && time < c.start + c.duration;
  const still = (c: Clip): Clip => ({
    ...c,
    start: 0,
    duration: FRAME,
    in: c.freeze ? c.in : c.in + (time - c.start) * c.speed,
    fadeIn: 0,
    fadeOut: 0,
  });
  return {
    ...doc,
    tracks: doc.tracks.map((t) => {
      // Di tengah cross dissolve, klip sebelumnya ikut terlihat.
      const mixed = (c: Clip): Clip => {
        const m = t.kind === "video" ? transition(doc, t.clips, t.clips.indexOf(c)) : null;
        const offset = time - c.start;
        if (!m || offset >= m.length) return { ...still(c), mix: undefined, dissolve: 0 };
        const from = m.from.freeze ? m.from : { ...m.from, in: m.from.in + offset * m.from.speed };
        return { ...still(c), mix: { from: { ...from, freeze: true }, length: m.length, offset } };
      };
      const clips = t.kind === "video" || t.kind === "overlay" ? t.clips.filter(at).map(mixed) : [];
      return { ...t, clips: t.kind === "video" ? clips.map((c) => ({ ...c, freeze: true })) : clips };
    }),
  };
}

export function framePlan(doc: Doc, time: number, ratio: Ratio, resolution: 720 | 1080, text: TextRenderer): RenderPlan {
  const options = { resolution, fps: 30, quality: "tinggi" as const, encoder: "cpu" as const, output: "" };
  return buildPlan({ ...stillDoc(doc, time), ratio }, options, { text });
}
