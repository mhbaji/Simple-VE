// Satu frame timeline dirender lewat jalur ekspor yang sama, jadi crop, warna,
// overlay, dan kotak blur pasti ikut.
import { buildPlan } from "./render.ts";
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
      const clips = t.kind === "video" || t.kind === "overlay" ? t.clips.filter(at).map(still) : [];
      return { ...t, clips: t.kind === "video" ? clips.map((c) => ({ ...c, freeze: true })) : clips };
    }),
  };
}

export function framePlan(doc: Doc, time: number, ratio: Ratio, resolution: 720 | 1080, text: TextRenderer): RenderPlan {
  const options = { resolution, fps: 30, quality: "tinggi" as const, encoder: "cpu" as const, output: "" };
  return buildPlan({ ...stillDoc(doc, time), ratio }, options, { text });
}
