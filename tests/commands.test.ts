import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyCommand, docDuration, emptyDoc, newHistory, normalizeDoc, redo, run, undo, videoTrack,
} from "../src/state/commands.ts";
import { captionClips, highlightWord } from "../src/state/captions.ts";
import { groupWords } from "../src/transcript.ts";
import { scriptWords } from "../src/voiceScript.ts";
import { stillDoc } from "../src/thumbnail.ts";
import { addHeard, newLines, pendingParts, toSource } from "../src/captionAuto.ts";
import { formatSrt, parseSrt } from "../src/srt.ts";
import { buildPlan, fadeLevel, frameSize, place, transition } from "../src/render.ts";
import { DUCK_GAIN, duckEnvelope, gainAt, speechIntervals } from "../src/ducking.ts";
import type { Doc, Media } from "../src/types.ts";

const media = (id: string, duration: number): Media => ({
  kind: "video", id, name: `${id}.mp4`, path: `C:\\v\\${id}.mp4`, duration,
  width: 1920, height: 1080, fps: 30, hasAudio: true, needsProxy: false, heavy: false,
});

function twoClips() {
  let h = newHistory(emptyDoc("9:16"));
  h = run(h, { type: "addMedia", media: [media("a", 4), media("b", 6)] });
  h = run(h, { type: "addClip", clipId: "1", mediaId: "a" });
  return run(h, { type: "addClip", clipId: "2", mediaId: "b" });
}

const layout = (doc: Doc) => videoTrack(doc).clips.map((c) => [c.id, c.start, c.in, c.duration]);
const audio = (doc: Doc) => doc.tracks.filter((t) => t.kind === "audio").flatMap((t) => t.clips);
const picturesAbove = (doc: Doc) => doc.tracks.filter((t) => t.kind === "visual" && !t.main).map((t) => t.clips.map((c) => c.id));
const sounds = (doc: Doc) => audio(doc).map((c) => [c.id, c.start, c.in, c.duration]);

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
  const h = run(twoClips(), { type: "setTrack", trackId: "g1", patch: { locked: true } });
  assert.equal(run(h, { type: "addClip", clipId: "3", mediaId: "a" }), h);
  assert.equal(run(h, { type: "remove", clipIds: ["1"] }), h);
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

test("duplikat, tempel, dan freeze membawa suaranya", () => {
  let doc = twoClips().doc;
  doc = applyCommand(doc, { type: "duplicate", targets: [{ clipId: "1", newId: "d" }] });
  assert.deepEqual(layout(doc).map((c) => c[0]), ["1", "d", "2"]);
  const copy = videoTrack(doc).clips[2];
  doc = applyCommand(doc, { type: "paste", time: 0, items: [{ trackId: "g1", kind: "visual", clip: { ...copy, id: "p", link: undefined } }] });
  assert.deepEqual(layout(doc).map((c) => c[0]), ["p", "1", "d", "2"]);
  doc = applyCommand(doc, { type: "freeze", time: 2, ids: ["f", "r"], duration: 3 });
  assert.deepEqual(layout(doc).map((c) => c[0]), ["p", "f", "r", "1", "d", "2"]);
  // tiap klip gambar bersuara punya pasangannya, di waktu dan potongan yang sama
  for (const picture of videoTrack(doc).clips.filter((c) => c.link)) {
    const sound = audio(doc).find((c) => c.link === picture.link)!;
    assert.deepEqual([sound.start, sound.in, sound.duration], [picture.start, picture.in, picture.duration]);
  }
  // freeze frame tidak bersuara
  assert.equal(videoTrack(doc).clips[1].link, undefined);
});

test("gambar dan suara diedit bersama, sampai pasangannya dilepas", () => {
  let doc = twoClips().doc;
  assert.deepEqual(sounds(doc), [["1-suara", 0, 0, 4], ["2-suara", 4, 0, 6]]);
  assert.ok(videoTrack(doc).clips.every((c) => c.muted));
  // dipotong lewat klip suaranya: gambarnya ikut
  doc = applyCommand(doc, { type: "split", time: 6, targets: [{ clipId: "2-suara", newId: "3" }] });
  assert.deepEqual(layout(doc), [["1", 0, 0, 4], ["2", 4, 0, 2], ["3", 6, 2, 4]]);
  assert.deepEqual(sounds(doc), [["1-suara", 0, 0, 4], ["2-suara", 4, 0, 2], ["3-suara", 6, 2, 4]]);
  doc = applyCommand(doc, { type: "trim", clipId: "1-suara", edge: "end", time: 3 });
  assert.deepEqual(sounds(doc).map((c) => c[1]), [0, 3, 5]);
  // volume ke suara, fade ke keduanya
  doc = applyCommand(doc, { type: "updateClips", clipIds: ["1"], patch: { volume: 0.5, fadeIn: 1, zoom: 2 } });
  assert.deepEqual([audio(doc)[0].volume, audio(doc)[0].fadeIn, audio(doc)[0].zoom], [0.5, 1, 1]);
  assert.deepEqual([videoTrack(doc).clips[0].volume, videoTrack(doc).clips[0].fadeIn, videoTrack(doc).clips[0].zoom], [1, 1, 2]);
  doc = applyCommand(doc, { type: "remove", clipIds: ["2-suara"] });
  assert.deepEqual(layout(doc).map((c) => c[0]), ["1", "3"]);
  assert.deepEqual(sounds(doc).map((c) => c[0]), ["1-suara", "3-suara"]);
  // setelah dilepas, suara bisa digeser dan dihapus sendiri
  doc = applyCommand(doc, { type: "unlink", clipIds: ["1"] });
  doc = applyCommand(doc, { type: "moveLayer", clipId: "1-suara", start: 1.5 });
  assert.equal(audio(doc)[0].start, 1.5);
  doc = applyCommand(doc, { type: "remove", clipIds: ["1-suara"] });
  assert.deepEqual(layout(doc).map((c) => c[0]), ["1", "3"]);
});

test("banyak baris: tambah, pindah antar baris, dan hapus yang kosong", () => {
  let doc = twoClips().doc;
  doc = applyCommand(doc, { type: "addTrack", kind: "visual", id: "atas" });
  doc = applyCommand(doc, { type: "addTrack", kind: "audio", id: "bawah" });
  assert.deepEqual(doc.tracks.map((t) => t.id), ["atas", "g2", "g1", "a1", "bawah"]);
  // klip utama dinaikkan ke baris bebas: sisanya merapat, suaranya ikut ke waktu baru
  doc = applyCommand(doc, { type: "moveLayer", clipId: "1", start: 2, trackId: "atas" });
  assert.deepEqual(layout(doc), [["2", 0, 0, 6]]);
  assert.deepEqual(sounds(doc), [["1-suara", 2, 0, 4], ["2-suara", 0, 0, 6]]);
  // suara pasangan pindah baris tanpa melepas pasangan
  doc = applyCommand(doc, { type: "moveLayer", clipId: "1-suara", start: 3, trackId: "bawah" });
  assert.equal(doc.tracks.find((t) => t.id === "bawah")!.clips[0].start, 3);
  assert.equal(doc.tracks.find((t) => t.id === "atas")!.clips[0].start, 3);
  // kembali ke baris utama
  doc = applyCommand(doc, { type: "moveLayer", clipId: "1", start: 0, trackId: "g1" });
  assert.deepEqual(layout(doc), [["1", 0, 0, 4], ["2", 4, 0, 6]]);
  assert.equal(applyCommand(doc, { type: "removeTrack", trackId: "g1" }), doc);
  assert.equal(applyCommand(doc, { type: "removeTrack", trackId: "atas" }).tracks.length, 4);
});

/** Project versi 1: satu baris untuk tiap jenis. */
function oldDoc(): Doc {
  const track = (kind: string, clips: object[], muted = false) => ({ id: kind, kind, hidden: false, muted, locked: false, clips });
  return {
    ratio: "9:16",
    media: [media("a", 4), { ...media("m", 60), kind: "audio" as const }],
    tracks: [
      track("overlay", []),
      track("video", [{ id: "1", mediaId: "a", start: 0, in: 0, duration: 4, volume: 0.8, fadeIn: 1 }]),
      track("audio", []),
      track("caption", [{ id: "c", mediaId: "", start: 1, in: 0, duration: 1, freeze: true, caption: "halo" }]),
      track("voiceover", []),
      track("music", [{ id: "mu", mediaId: "m", start: 0, in: 0, duration: 30 }]),
      track("sfx", []),
    ],
  } as unknown as Doc;
}

test("project lama dipindahkan ke dua jenis baris", () => {
  const doc = normalizeDoc(oldDoc());
  assert.deepEqual(doc.tracks.map((t) => [t.kind, !!t.main, t.clips.map((c) => c.id)]), [
    ["visual", false, ["c"]], ["visual", false, []], ["visual", true, ["1"]],
    ["audio", false, ["1-suara"]], ["audio", false, ["mu"]],
  ]);
  assert.equal(videoTrack(doc).clips[0].speed, 1);
  assert.equal(videoTrack(doc).clips[0].muted, true);
  assert.deepEqual([audio(doc)[0].volume, audio(doc)[0].fadeIn, audio(doc)[0].muted], [0.8, 1, false]);
  assert.equal(audio(doc)[1].role, "music");
  // musik tidak memperpanjang hasil
  assert.equal(docDuration(doc), 4);
  // dibuka lagi tidak berubah
  assert.deepEqual(normalizeDoc(doc), doc);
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

const style = { content: "Halo", font: "Arial", size: 48, color: "#ffffff", bold: true, shadow: true, background: false, backgroundColor: "#000000" };
const renderText = () => ({ png: "AA==", left: 10, top: 20, width: 100, height: 40 });
const music: Media = { ...media("m", 60), kind: "audio" };
const photo: Media = { ...media("p", 0), kind: "image" };

function layered() {
  let doc = twoClips().doc; // video 10 detik
  doc = applyCommand(doc, { type: "addMedia", media: [music, photo] });
  doc = applyCommand(doc, { type: "addLayer", clipId: "mu", mediaId: "m", time: 0 });
  doc = applyCommand(doc, { type: "addText", clipId: "t", time: 1, text: style, y: -0.3 });
  return applyCommand(doc, { type: "addLayer", clipId: "im", mediaId: "p", time: 2 });
}

test("lapisan: yang baru di baris atas, audio ke baris audio", () => {
  const doc = layered();
  // gambar menimpa teks yang sewaktu, jadi dapat baris baru di atasnya
  assert.deepEqual(picturesAbove(doc), [["im"], ["t"]]);
  assert.deepEqual(audio(doc).map((c) => [c.id, c.role]), [["1-suara", undefined], ["2-suara", undefined], ["mu", "music"]]);
  // gambar tidak boleh masuk baris utama
  assert.equal(applyCommand(doc, { type: "addClip", clipId: "z", mediaId: "p" }), doc);
});

test("musik panjang tidak memperpanjang video", () => {
  const doc = layered();
  assert.equal(docDuration(doc), 10);
  const plan = buildPlan(doc, { resolution: 720, fps: 30, quality: "hemat", encoder: "cpu", output: "x.mp4" }, { text: renderText });
  assert.equal(plan.frames, 300);
  const song = plan.audio.find((a) => a.duck)!;
  assert.equal(song.samples, 10 * 48000);
  assert.equal(plan.audio.length, 3);
  // digambar dari baris bawah ke atas: teks dulu, lalu gambar
  assert.deepEqual(plan.layers.map((l) => [l.start, l.frames, l.png !== ""]), [[30, 120, true], [60, 120, false]]);
});

test("musik mengecil hanya saat suara cukup keras", () => {
  const doc = layered();
  // klip a: hening 1 detik, bicara 1 detik, lalu hening
  const levels = { "C:\\v\\a.mp4": Array.from({ length: 80 }, (_, i) => (i >= 20 && i < 40 ? -20 : -60)) };
  const intervals = speechIntervals(doc, levels);
  assert.equal(intervals.length, 1);
  assert.ok(Math.abs(intervals[0][0] - 1) < 0.06 && Math.abs(intervals[0][1] - 2) < 0.06);
  const envelope = duckEnvelope(intervals);
  assert.equal(gainAt(envelope, 0), 1);
  assert.equal(gainAt(envelope, 1.5), DUCK_GAIN);
  assert.equal(gainAt(envelope, 5), 1);
});

const cues = (list: [number, number, string][]) => list.map(([start, end, text], i) => ({ id: `c${i}`, start, end, text }));
const captionsOf = (doc: ReturnType<typeof layered>) =>
  captionClips(doc).map((c) => [+c.start.toFixed(2), +(c.start + c.duration).toFixed(2), c.caption]);

test("SRT dibaca dan ditulis kembali", () => {
  const srt = "\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Halo</i>\r\nsemua\r\n\r\n2\n00:01:00.2 --> 00:01:01.000\nDua\n\nrusak\n";
  const parsed = parseSrt(srt);
  assert.deepEqual(parsed, [{ start: 1, end: 2.5, text: "Halo\nsemua" }, { start: 60.2, end: 61, text: "Dua" }]);
  assert.deepEqual(parseSrt(formatSrt(parsed)), parsed);
});

test("caption mengikuti potongan video", () => {
  let doc = twoClips().doc; // a: 0-4, b: 4-10
  doc = applyCommand(doc, { type: "addCaptions", items: cues([[1, 2, "satu"], [5, 7, "dua"]]), replace: true });
  assert.equal(docDuration(doc), 10);
  const ids = videoTrack(doc).clips.map((c) => c.id);
  // urutan klip ditukar
  assert.deepEqual(captionsOf(applyCommand(doc, { type: "moveClip", clipId: ids[1], toIndex: 0 })),
    [[1, 3, "dua"], [7, 8, "satu"]]);
  // klip pertama dihapus: captionnya ikut hilang, yang lain maju
  assert.deepEqual(captionsOf(applyCommand(doc, { type: "remove", clipIds: [ids[0]] })), [[1, 3, "dua"]]);
  // split tidak mengubah waktu; membuang potongan awal menggeser caption
  const cut = applyCommand(doc, { type: "split", time: 1.5, targets: [{ clipId: ids[0], newId: "x" }] });
  assert.deepEqual(captionsOf(cut), [[1, 2, "satu"], [5, 7, "dua"]]);
  assert.deepEqual(captionsOf(applyCommand(cut, { type: "remove", clipIds: [ids[0]] })), [[0, 0.5, "satu"], [3.5, 5.5, "dua"]]);
  // dipercepat 2x
  assert.deepEqual(captionsOf(applyCommand(doc, { type: "setSpeed", clipIds: [ids[0]], speed: 2 })),
    [[0.5, 1, "satu"], [3, 5, "dua"]]);
});

test("caption digabung, dipisah, dan masuk rencana ekspor", () => {
  let doc = twoClips().doc;
  doc = applyCommand(doc, { type: "addCaptions", items: cues([[1, 3, "satu dua"], [3, 4, "tiga"], [9, 20, "ekor"]]), replace: true });
  const merged = applyCommand(doc, { type: "mergeCaption", clipId: "c0" });
  assert.deepEqual(captionsOf(merged)[0], [1, 4, "satu dua tiga"]);
  const parts = applyCommand(doc, { type: "split", time: 2, targets: [{ clipId: "c0", newId: "n" }] });
  assert.deepEqual(captionsOf(parts).slice(0, 2), [[1, 2, "satu"], [2, 3, "dua"]]);

  const plan = buildPlan(doc, { resolution: 720, fps: 30, quality: "hemat", encoder: "cpu", output: "x.mp4" },
    { captions: (items) => ({ images: ["", ...items.map((i) => i.text)], top: 5 }) });
  assert.deepEqual(plan.captions.sequence.map((s) => [s.image, s.frames]), [[0, 30], [1, 60], [2, 30], [0, 150], [3, 30]]);
  assert.equal(plan.frames, 300);
});

const spoken = [
  { text: "Halo", start: 1, end: 1.4 }, { text: "semua.", start: 1.4, end: 2 },
  { text: "Kita", start: 5, end: 5.5 }, { text: "mulai", start: 6, end: 6.5 },
];

test("kata dari speech to text disusun jadi baris", () => {
  const lines = groupWords(spoken);
  assert.deepEqual(lines.map((l) => [l.text, l.start, +l.end.toFixed(2)]), [["Halo semua.", 1, 2.2], ["Kita mulai", 5, 6.7]]);
  assert.deepEqual(lines[1].words.map((w) => w.start), [0, 1]);
  const long = "Selamat pagi, kita mulai masak nasi goreng.".split(" ").map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.4 }));
  assert.deepEqual(groupWords(long).map((l) => l.text), ["Selamat pagi, kita mulai masak", "nasi goreng."]);
});

test("waktu kata ikut potongan, pisah, dan sorot di ekspor", () => {
  let doc = twoClips().doc; // a: 0-4, b: 4-10
  doc = applyCommand(doc, { type: "addCaptions", items: groupWords(spoken).map((l, i) => ({ ...l, id: `w${i}` })), replace: true });
  const caption = (d: Doc, i: number) => captionClips(d)[i];
  assert.equal(highlightWord(caption(doc, 1), 0.5), 0);
  assert.equal(highlightWord(caption(doc, 1), 1), 1);

  // dipercepat 2x: kata kedua juga maju dua kali lebih cepat
  const fast = applyCommand(doc, { type: "setSpeed", clipIds: [videoTrack(doc).clips[1].id], speed: 2 });
  assert.deepEqual(caption(fast, 1).words!.map((w) => +w.start.toFixed(2)), [0, 0.5]);

  // potong awal video melewati kata pertama: katanya ikut hilang
  const first = videoTrack(doc).clips[0].id;
  const trimmed = applyCommand(doc, { type: "trim", clipId: first, edge: "start", time: 1.4 });
  assert.equal(caption(trimmed, 0).caption, "semua.");
  assert.equal(caption(trimmed, 0).words!.length, 1);

  const parts = applyCommand(doc, { type: "split", time: 5.8, targets: [{ clipId: "w1", newId: "n" }] });
  assert.deepEqual(captionClips(parts).slice(1).map((c) => [c.caption, +c.words![0].start.toFixed(2)]), [["Kita", 0], ["mulai", 0.2]]);

  const plan = buildPlan(doc, { resolution: 720, fps: 30, quality: "hemat", encoder: "cpu", output: "x.mp4" },
    { captions: (items) => ({ images: ["", ...items.map((i) => `${i.word}`)], top: 0 }) });
  assert.deepEqual(plan.captions.images, ["", "0", "1", "0", "1"]);
  // "semua." disorot mulai detik 1,4 = frame 42
  assert.deepEqual(plan.captions.sequence.slice(0, 3).map((s) => [s.image, s.frames]), [[0, 30], [1, 12], [2, 24]]);
});

test("waktu kata naskah mengikuti hasil dengar", () => {
  const heard = [{ text: "dua", start: 0.2, end: 0.6 }, { text: "puluh", start: 0.6, end: 1.2 }, { text: "ribu", start: 1.2, end: 2 }];
  // jumlah kata sama: waktunya dipakai apa adanya, teksnya dari naskah
  assert.deepEqual(scriptWords("Dua puluh ribu.", heard, 2.2).map((w) => [w.text, w.start]), [["Dua", 0.2], ["puluh", 0.6], ["ribu.", 1.2]]);
  const few = scriptWords("Rp20.000 saja", heard, 2.2);
  assert.equal(few[0].start, 0.2);
  assert.equal(few[1].end, 2);
  assert.ok(few[0].end <= few[1].start + 1e-9 && few[1].start < 2);
  // tanpa hasil dengar: dibagi rata menurut panjang huruf
  assert.deepEqual(scriptWords("ab cd", [], 2).map((w) => [w.start, w.end]), [[0, 1], [1, 2]]);
});

test("voice over ditaruh berurutan, menggantikan bagian yang sama", () => {
  let doc = twoClips().doc;
  const voice = (id: string, duration: number): Media => ({ ...media(id, duration), kind: "audio" });
  doc = applyCommand(doc, { type: "addMedia", media: [voice("s1", 2), voice("s2", 3), voice("s1b", 4)] });
  const line = { id: "k1", part: "p2", start: 0.5, end: 1.5, text: "halo", words: [{ text: "halo", start: 0, end: 1 }] };
  doc = applyCommand(doc, { type: "placeVoice", time: 1, captions: [line],
    items: [{ clipId: "a", part: "p1", mediaId: "s1" }, { clipId: "b", part: "p2", mediaId: "s2" }] });
  const voices = (d: Doc) => audio(d).filter((c) => c.part).map((c) => [c.id, c.start, c.duration]);
  assert.deepEqual(voices(doc), [["a", 1, 2], ["b", 3, 3]]);
  assert.deepEqual(captionsOf(doc), [[3.5, 4.5, "halo"]]);
  // caption dari naskah tidak ikut bergeser saat video dipotong
  const cut = applyCommand(doc, { type: "remove", clipIds: [videoTrack(doc).clips[0].id] });
  assert.deepEqual(captionsOf(cut), [[3.5, 4.5, "halo"]]);
  doc = applyCommand(doc, { type: "placeVoice", time: 0, captions: [], items: [{ clipId: "c", part: "p1", mediaId: "s1b" }] });
  assert.deepEqual(voices(doc), [["b", 3, 3], ["c", 0, 4]]);
});

test("kotak blur dan warna masuk rencana ekspor; frame thumbnail diambil di posisi yang benar", () => {
  let doc = twoClips().doc;
  const first = videoTrack(doc).clips[0];
  doc = applyCommand(doc, { type: "updateClips", clipIds: [first.id], patch: { adjust: { brightness: 20, contrast: 0, saturation: -100 } } });
  doc = applyCommand(doc, { type: "addBlur", clipId: "blur", time: 1 });
  const plan = buildPlan(doc, { resolution: 720, fps: 30, quality: "standar", encoder: "cpu", output: "x.mp4" });
  assert.deepEqual((plan.segments[0] as { adjust?: number[] }).adjust, [1.2, 1, 0]);
  const box = plan.layers[0];
  assert.ok(box.blur && box.start === 30);
  // di dalam bingkai dan genap
  assert.ok([box.x, box.y, box.width, box.height].every((v) => v % 2 === 0));
  assert.ok(box.x + box.width <= plan.width && box.y + box.height <= plan.height);

  const still = stillDoc(doc, 1.5);
  assert.equal(videoTrack(still).clips.length, 1);
  assert.equal(videoTrack(still).clips[0].in, first.in + 1.5);
  assert.equal(still.tracks.find((t) => t.id === "g2")!.clips.length, 1);
  assert.equal(stillDoc(doc, 0.5).tracks.find((t) => t.id === "g2")!.clips.length, 0);
});

test("cross dissolve melanjutkan klip sebelumnya tanpa menggeser timeline", () => {
  const options = { resolution: 720, fps: 30, quality: "standar", encoder: "cpu", output: "x.mp4" } as const;
  let h = run(twoClips(), { type: "updateClips", clipIds: ["1"], patch: { fadeOut: 1 } });
  h = run(h, { type: "trim", clipId: "1", edge: "end", time: 3 });
  h = run(h, { type: "updateClips", clipIds: ["2"], patch: { dissolve: 1 } });
  // fade di sambungan yang sama dilepas, durasi tetap
  assert.equal(videoTrack(h.doc).clips[0].fadeOut, 0);
  assert.equal(docDuration(h.doc), 9);
  const [first, second] = buildPlan(h.doc, options).segments as any[];
  assert.equal(first.mix, undefined);
  assert.deepEqual([second.mix.frames, second.mix.offset, second.mix.tail.from, second.mix.tail.volume], [30, 0, 3, 0]);
  // thumbnail di tengah dissolve tetap memuat klip lama
  const still = buildPlan(stillDoc(h.doc, 3.5), options).segments[0] as any;
  assert.deepEqual([still.mix.offset, still.mix.frames, still.mix.tail.from], [15, 30, 3.5]);
  // memilih fade lagi melepas dissolve
  const faded = run(h, { type: "updateClips", clipIds: ["2"], patch: { fadeIn: 0.5 } });
  assert.equal(videoTrack(faded.doc).clips[1].dissolve, 0);
});

test("tidak ada transisi di luar ujung track", () => {
  const { doc } = twoClips();
  const clips = videoTrack(doc).clips;
  for (const index of [-1, 0, clips.length]) assert.equal(transition(doc, clips, index), null);
});

test("auto caption hanya mendengarkan audio yang belum pernah", () => {
  let doc = twoClips().doc; // a: 0-4, b: 4-10
  const ranges = (d: Doc, heard = {}) => pendingParts(d, heard).map((p) => [p.mediaId, p.from, p.to, p.start]);
  const parts = pendingParts(doc, {});
  assert.deepEqual(ranges(doc), [["a", 0, 4, 0], ["b", 0, 6, 4]]);
  const heard = addHeard({}, parts);
  // memotong, menggeser, menduplikat, dan mempercepat tidak menambah pekerjaan
  let edited = applyCommand(doc, { type: "split", time: 2, targets: [{ clipId: "1", newId: "x" }] });
  edited = applyCommand(edited, { type: "moveClip", clipId: "2", toIndex: 0 });
  edited = applyCommand(edited, { type: "duplicate", targets: [{ clipId: "x", newId: "y" }] });
  assert.deepEqual(ranges(applyCommand(edited, { type: "setSpeed", clipIds: ["2"], speed: 2 }), heard), []);
  // audio baru: hanya bagiannya
  let more = applyCommand(doc, { type: "addMedia", media: [media("c", 3)] });
  more = applyCommand(more, { type: "addClip", clipId: "3", mediaId: "c" });
  assert.deepEqual(ranges(more, heard), [["c", 0, 3, 10]]);
  // musik dan klip bisu dilewati
  const muted = applyCommand(more, { type: "updateClips", clipIds: ["3"], patch: { muted: true } });
  assert.deepEqual(ranges(muted, heard), []);
  // ujung klip yang dipanjangkan: hanya tambahannya
  const short = addHeard({}, pendingParts(applyCommand(doc, { type: "trim", clipId: "2", edge: "end", time: 7 }), {}));
  assert.deepEqual(ranges(doc, short), [["b", 3, 6, 7]]);
});

test("hasil dengar ditempatkan menurut susunan terbaru, tanpa menimpa caption", () => {
  const doc = twoClips().doc;
  const words = toSource([{ text: "satu", start: 0.5, end: 1 }, { text: "dua.", start: 1, end: 1.5 }, { text: "tiga", start: 5, end: 5.5 }],
    pendingParts(doc, {}));
  assert.deepEqual(words.map((w) => [w.mediaId, w.start]), [["a", 0.5], ["a", 1], ["b", 1]]);
  // klip ditukar selagi didengarkan
  const moved = applyCommand(doc, { type: "moveClip", clipId: "2", toIndex: 0 });
  assert.deepEqual(newLines(moved, words).map((l) => [l.text, l.start]), [["tiga", 1], ["satu dua.", 6.5]]);
  // baris yang sudah punya caption (sudah diperbaiki) tidak dibuat lagi
  const fixed = applyCommand(doc, { type: "addCaptions", items: [{ id: "c", start: 0.4, end: 1.7, text: "Satu, dua." }], replace: false });
  assert.deepEqual(newLines(fixed, words).map((l) => l.text), ["tiga"]);
  // audio yang sudah dibuang dilewati
  assert.deepEqual(newLines(applyCommand(doc, { type: "remove", clipIds: ["1"] }), words).map((l) => l.text), ["tiga"]);
});

test("caption mengikuti audionya di baris mana pun", () => {
  let doc = applyCommand(twoClips().doc, { type: "addMedia", media: [media("v", 3, "audio")] });
  // voice over di atas video yang suaranya lebih pelan
  doc = applyCommand(doc, { type: "updateClips", clipIds: ["1-suara"], patch: { volume: 0.3 } });
  doc = applyCommand(doc, { type: "placeVoice", time: 1, captions: [], items: [{ clipId: "vo", part: "p", mediaId: "v" }] });
  doc = applyCommand(doc, { type: "addCaptions", items: cues([[1.5, 2.5, "dari voice over"], [6, 7, "dari video b"]]), replace: true });
  const at = (d: Doc) => captionClips(d).map((c) => [+c.start.toFixed(2), c.caption]);
  const voice = applyCommand(doc, { type: "moveLayer", clipId: "vo", start: 6 });
  assert.deepEqual(at(voice), [[6, "dari video b"], [6.5, "dari voice over"]]);
  // dipercepat, dipotong, dan dihapus
  assert.deepEqual(at(applyCommand(doc, { type: "setSpeed", clipIds: ["vo"], speed: 2 }))[0], [1.25, "dari voice over"]);
  assert.deepEqual(at(applyCommand(doc, { type: "remove", clipIds: ["vo"] })), [[6, "dari video b"]]);
  // menggeser voice over tidak menarik caption video; menghapus video tidak menarik voice over
  assert.deepEqual(at(applyCommand(doc, { type: "remove", clipIds: ["1"] })), [[1.5, "dari voice over"], [2, "dari video b"]]);
  // suara yang sudah dilepas dari gambarnya
  let free = applyCommand(doc, { type: "unlink", clipIds: ["2"] });
  free = applyCommand(free, { type: "moveLayer", clipId: "2-suara", start: 20 });
  assert.deepEqual(at(free).at(-1), [22, "dari video b"]);
  // musik tidak diikuti
  const music = applyCommand(doc, { type: "updateClips", clipIds: ["vo"], patch: { role: "music" } });
  assert.deepEqual(at(applyCommand(music, { type: "moveLayer", clipId: "vo", start: 6 })), at(doc));
});

test("penempatan otomatis memisahkan caption dari gambar lain", () => {
  const caption = (d: Doc) => d.tracks.filter((t) => t.clips.some((c) => c.caption !== undefined));
  const mixed = (d: Doc) => caption(d).some((t) => t.clips.some((c) => c.caption === undefined));
  const captions = { type: "addCaptions" as const, items: cues([[1, 2, "satu"], [5, 6, "dua"]]), replace: true };
  // caption dulu, baru B-roll
  let doc = applyCommand(twoClips().doc, captions);
  doc = applyCommand(doc, { type: "addLayer", clipId: "br", mediaId: "a", time: 1 });
  doc = applyCommand(doc, { type: "addText", clipId: "t", time: 8, y: 0, text: { content: "x", font: "Arial", size: 40, color: "#fff", bold: true, shadow: true, background: false, backgroundColor: "#000" } });
  assert.equal(mixed(doc), false);
  // B-roll dulu, baru caption, di waktu yang tidak bertabrakan
  let other = applyCommand(twoClips().doc, { type: "addLayer", clipId: "br", mediaId: "a", time: 20 });
  other = applyCommand(other, captions);
  assert.equal(mixed(other), false);
  assert.equal(caption(other).length, 1);
});
