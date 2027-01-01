import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyCommand, docDuration, emptyDoc, newHistory, normalizeDoc, redo, run, undo, videoTrack,
} from "../src/state/commands.ts";
import { buildPlan, fadeLevel, frameSize, place } from "../src/render.ts";
import type { Doc, Media } from "../src/types.ts";

const media = (id: string, duration: number): Media => ({
  id, name: `${id}.mp4`, path: `C:\\v\\${id}.mp4`, duration,
  width: 1920, height: 1080, fps: 30, hasAudio: true, needsProxy: false, heavy: false,
});

function twoClips() {
  let h = newHistory(emptyDoc("9:16"));
  h = run(h, { type: "addMedia", media: [media("a", 4), media("b", 6)] });
  h = run(h, { type: "addClip", clipId: "1", mediaId: "a" });
  return run(h, { type: "addClip", clipId: "2", mediaId: "b" });
}

const layout = (doc: Doc) => videoTrack(doc).clips.map((c) => [c.id, c.start, c.in, c.duration]);
const audio = (doc: Doc) => doc.tracks.find((t) => t.kind === "audio")!.clips;

test("klip video tersusun rapat dan bisa digeser urutannya", () => {
  const h = twoClips();
  assert.deepEqual(layout(h.doc), [["1", 0, 0, 4], ["2", 4, 0, 6]]);
  const moved = run(h, { type: "moveClip", clipId: "2", toIndex: 0 });
  assert.deepEqual(layout(moved.doc), [["2", 0, 0, 6], ["1", 6, 0, 4]]);
  assert.equal(docDuration(h.doc), 10);
});

test("undo, redo, dan gabungan langkah slider", () => {
  const h = twoClips();
  const back = undo(h);
  assert.equal(videoTrack(back.doc).clips.length, 1);
  assert.deepEqual(redo(back).doc, h.doc);
  let s = run(h, { type: "updateClips", clipIds: ["1"], patch: { volume: 0.5 } });
  s = run(s, { type: "updateClips", clipIds: ["1"], patch: { volume: 0.2 } }, true);
  assert.deepEqual(undo(s).doc, h.doc);
});

test("perintah tanpa perubahan tidak masuk riwayat", () => {
  const h = twoClips();
  assert.equal(run(h, { type: "addMedia", media: [media("a", 4)] }), h);
  assert.equal(run(h, { type: "moveClip", clipId: "1", toIndex: 0 }), h);
  assert.equal(run(h, { type: "setRatio", ratio: "9:16" }), h);
  assert.equal(run(h, { type: "updateClips", clipIds: ["1"], patch: { volume: 1 } }), h);
  assert.equal(run(h, { type: "split", time: 4, targets: [{ clipId: "2", newId: "3" }] }), h);
});

test("track terkunci tidak bisa diubah", () => {
  const h = run(twoClips(), { type: "setTrack", trackId: "video", patch: { locked: true } });
  assert.equal(run(h, { type: "addClip", clipId: "3", mediaId: "a" }), h);
  assert.equal(run(h, { type: "remove", clipIds: ["1"] }), h);
  assert.equal(run(h, { type: "detachAudio", targets: [{ clipId: "1", newId: "x" }] }), h);
});

test("split, trim, hapus, dan kecepatan", () => {
  let doc = twoClips().doc;
  doc = applyCommand(doc, { type: "split", time: 6, targets: [{ clipId: "2", newId: "3" }] });
  assert.deepEqual(layout(doc), [["1", 0, 0, 4], ["2", 4, 0, 2], ["3", 6, 2, 4]]);
  doc = applyCommand(doc, { type: "trim", clipId: "3", edge: "start", time: 7 });
  assert.deepEqual(layout(doc)[2], ["3", 6, 3, 3]);
  // tidak bisa melewati ujung file (b = 6 detik)
  doc = applyCommand(doc, { type: "trim", clipId: "3", edge: "end", time: 99 });
  assert.deepEqual(layout(doc)[2], ["3", 6, 3, 3]);
  doc = applyCommand(doc, { type: "remove", clipIds: ["2"] });
  assert.deepEqual(layout(doc), [["1", 0, 0, 4], ["3", 4, 3, 3]]);
  doc = applyCommand(doc, { type: "setSpeed", clipIds: ["1"], speed: 2 });
  assert.deepEqual(layout(doc), [["1", 0, 0, 2], ["3", 2, 3, 3]]);
});

test("duplikat, tempel, freeze, dan pisah audio", () => {
  let doc = twoClips().doc;
  doc = applyCommand(doc, { type: "duplicate", targets: [{ clipId: "1", newId: "d" }] });
  assert.deepEqual(layout(doc).map((c) => c[0]), ["1", "d", "2"]);
  const copy = videoTrack(doc).clips[2];
  doc = applyCommand(doc, { type: "paste", time: 0, items: [{ kind: "video", clip: { ...copy, id: "p" } }] });
  assert.deepEqual(layout(doc).map((c) => c[0]), ["p", "1", "d", "2"]);
  doc = applyCommand(doc, { type: "freeze", time: 2, ids: ["f", "r"], duration: 3 });
  assert.deepEqual(layout(doc).map((c) => c[0]), ["p", "f", "r", "1", "d", "2"]);
  doc = applyCommand(doc, { type: "detachAudio", targets: [{ clipId: "1", newId: "au" }] });
  assert.equal(audio(doc)[0].start, videoTrack(doc).clips[3].start);
  assert.equal(videoTrack(doc).clips[3].muted, true);
  doc = applyCommand(doc, { type: "moveAudio", clipId: "au", start: 1.5 });
  assert.equal(audio(doc)[0].start, 1.5);
});

test("project tahap 1 dilengkapi saat dibuka", () => {
  const old = { ratio: "9:16", media: [], tracks: [{ id: "video", kind: "video", hidden: false, muted: false, locked: false, clips: [{ id: "1", mediaId: "a", start: 0, in: 0, duration: 4 }] }] };
  const doc = normalizeDoc(old as unknown as Doc);
  assert.equal(videoTrack(doc).clips[0].speed, 1);
  assert.equal(doc.tracks.length, 7);
});

test("rencana ekspor: jumlah frame tidak menumpuk selisih", () => {
  let doc = twoClips().doc;
  // 30 potongan pendek dengan panjang bukan kelipatan frame
  for (let i = 0; i < 30; i++) {
    const last = videoTrack(doc).clips.at(-1)!;
    doc = applyCommand(doc, { type: "split", time: last.start + 0.11, targets: [{ clipId: last.id, newId: `s${i}` }] });
  }
  const plan = buildPlan(doc, { resolution: 1080, fps: 30, quality: "standar", encoder: "nvenc", output: "x.mp4" });
  assert.equal(plan.frames, 300);
  assert.equal(plan.segments.reduce((n, s) => n + s.frames, 0), 300);
});

test("posisi gambar dan fade", () => {
  const doc = twoClips().doc;
  const clip = videoTrack(doc).clips[0];
  const p = place(frameSize("9:16", 1080), media("a", 4), clip);
  assert.deepEqual([p.left, Math.round(p.top), p.width, Math.round(p.height)], [0, 656, 1080, 608]);
  const turned = place(frameSize("9:16", 1080), media("a", 4), { ...clip, rotate: 90 });
  assert.deepEqual([turned.width, turned.height], [1080, 1920]);
  assert.equal(fadeLevel({ ...clip, fadeIn: 1 }, 0.5), 0.5);
  assert.equal(fadeLevel({ ...clip, fadeOut: 2 }, 3), 0.5);
});
