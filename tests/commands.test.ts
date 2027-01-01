import { test } from "node:test";
import assert from "node:assert/strict";
import { docDuration, emptyDoc, newHistory, redo, run, undo, videoTrack } from "../src/state/commands.ts";
import type { Media } from "../src/types.ts";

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

const layout = (h: ReturnType<typeof twoClips>) => videoTrack(h.doc).clips.map((c) => [c.id, c.start]);

test("klip video tersusun rapat dan bisa digeser urutannya", () => {
  const h = twoClips();
  assert.deepEqual(layout(h), [["1", 0], ["2", 4]]);
  assert.deepEqual(layout(run(h, { type: "moveClip", clipId: "2", toIndex: 0 })), [["2", 0], ["1", 6]]);
  assert.equal(docDuration(h.doc), 10);
});

test("undo dan redo", () => {
  const h = twoClips();
  const back = undo(h);
  assert.deepEqual(layout(back), [["1", 0]]);
  assert.deepEqual(layout(redo(back)), layout(h));
});

test("perintah tanpa perubahan tidak masuk riwayat", () => {
  const h = twoClips();
  assert.equal(run(h, { type: "addMedia", media: [media("a", 4)] }), h);
  assert.equal(run(h, { type: "moveClip", clipId: "1", toIndex: 0 }), h);
  assert.equal(run(h, { type: "setRatio", ratio: "9:16" }), h);
});

test("track terkunci tidak bisa diubah", () => {
  const h = run(twoClips(), { type: "setTrack", trackId: "video", patch: { locked: true } });
  assert.equal(run(h, { type: "addClip", clipId: "3", mediaId: "a" }), h);
  assert.equal(run(h, { type: "moveClip", clipId: "2", toIndex: 0 }), h);
});
