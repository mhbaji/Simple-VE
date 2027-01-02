// Alat untuk asisten AI. Semuanya lewat perintah yang sama dengan tombol,
// jadi perubahannya langsung terlihat dan bisa di-undo.
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { TEMPLATES } from "../../remotion/templates";
import type { AssetProps, TemplateId } from "../../remotion/templates";
import { api } from "../api";
import { captionSrt } from "../captionFile";
import { scriptCaptions } from "../voiceScript";
import { TEXT_PRESETS } from "../textImage";
import type { Clip, Media } from "../types";
import { useAutoCaption } from "./autoCaption";
import { ask } from "./confirm";
import { captionClips } from "./captions";
import { docDuration, videoTrack } from "./commands";
import type { Command } from "./commands";
import { renderProject, useExport } from "./export";
import { useStore } from "./store";
import { partnerOf } from "./tracks";
import { useVoice } from "./voice";

/** true setelah ada perintah dari asisten. */
export const useAssistant = create(() => ({ used: false }));

const uid = (): string => crypto.randomUUID();
const round = (n: number) => Math.round(n * 1000) / 1000;
let calls = 0;

function project() {
  const { open } = useStore.getState();
  if (!open) throw new Error("Belum ada project yang terbuka. Pakai open_project atau create_project.");
  return open;
}
const doc = () => project().history.doc;
const settings = () => useStore.getState().settings!;

function clip(id: string): Clip {
  const found = doc().tracks.flatMap((t) => t.clips).find((c) => c.id === id);
  if (!found) throw new Error(`Klip ${id} tidak ada. Lihat get_project.`);
  return found;
}

/** Jalankan perintah timeline; satu panggilan asisten menjadi satu langkah undo. */
function apply(...commands: Command[]) {
  const before = project().history;
  const { dispatch, endGroup } = useStore.getState();
  endGroup();
  const group = `mcp:${++calls}`;
  commands.forEach((c) => dispatch(c, group));
  endGroup();
  if (project().history === before) {
    throw new Error("Tidak ada yang berubah. Periksa id, waktu, dan apakah barisnya terkunci.");
  }
}

/** Jalankan aksi aplikasi yang melaporkan kegagalan lewat pesan di layar. */
async function reporting(action: () => Promise<unknown>) {
  useStore.setState({ error: null });
  await action();
  const { error } = useStore.getState();
  if (error) throw new Error(error);
}

async function addFile(path: string): Promise<Media> {
  const media = await useStore.getState().addFile(path);
  if (!media) throw new Error(useStore.getState().error ?? "File tidak bisa ditambahkan.");
  return media;
}

function place(mediaId: string, time: number, track?: "music" | "sfx") {
  const clipId = uid();
  apply({ type: "addLayer", clipId, mediaId, time, track });
  return clipId;
}

const captions = () =>
  captionClips(doc()).map((c) => ({ clipId: c.id, start: round(c.start), end: round(c.start + c.duration), text: c.caption }));

function describe() {
  const d = doc();
  return {
    name: project().name,
    ratio: d.ratio,
    duration: round(docDuration(d)),
    media: d.media.map((m) => ({ mediaId: m.id, kind: m.kind, name: m.name, duration: round(m.duration) })),
    // Urutan dari atas ke bawah; baris gambar atas menutupi yang di bawah.
    tracks: d.tracks.map((t) => ({
      track: t.main ? "utama" : t.kind === "visual" ? "gambar" : "audio",
      ...(t.locked && { locked: true }),
      clips: t.clips.map((c) => ({
        clipId: c.id,
        start: round(c.start),
        end: round(c.start + c.duration),
        ...(c.mediaId && { media: d.media.find((m) => m.id === c.mediaId)?.name, sourceStart: round(c.in) }),
        ...(c.speed !== 1 && { speed: c.speed }),
        ...(c.muted && { muted: true }),
        ...(c.role && { role: c.role }),
        ...(c.link && { pair: c.link }),
        ...(c.caption !== undefined && { caption: c.caption }),
        ...(c.text && { text: c.text.content }),
        ...(c.blurBox && { blur: true }),
      })),
    })),
    voiceScript: d.voice.map((p) => ({ text: p.text, generated: !!p.audio })),
  };
}

async function libraryItem(kind: "aset" | "audio", id: string) {
  const { libraryDir } = settings();
  const list = kind === "aset" ? await api.listAssets(libraryDir) : await api.listSounds(libraryDir);
  const item = list.find((i) => i.id === id);
  if (!item) throw new Error(`${id} tidak ada di library. Lihat list_library.`);
  return item;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TOOLS: Record<string, (args: any) => Promise<unknown>> = {
  async get_status() {
    const { open } = useStore.getState();
    const job = useExport.getState().job;
    return {
      openProject: open ? { name: open.name, dir: open.dir } : null,
      projects: (await api.listProjects()).map((p) => ({ name: p.name, dir: p.dir, ratio: p.ratio, duration: round(p.duration) })),
      export: job && { status: job.status, percent: Math.floor(job.percent), output: job.plan.output, error: job.error },
    };
  },

  async open_project({ dir }) {
    if (!(await api.listProjects()).some((p) => p.dir === dir)) throw new Error("Project tidak ada di daftar get_status.");
    if (useStore.getState().open && !(await useStore.getState().closeProject())) throw new Error("Project lama gagal disimpan.");
    await useStore.getState().openProject(dir);
    return describe();
  },

  async create_project({ name, ratio }) {
    if (useStore.getState().open && !(await useStore.getState().closeProject())) throw new Error("Project lama gagal disimpan.");
    await useStore.getState().createProject(String(name), ratio ?? settings().defaultRatio);
    return describe();
  },

  async get_project() {
    return describe();
  },

  async get_transcript() {
    return { captions: captions() };
  },

  async import_media({ paths }) {
    project();
    await reporting(() => useStore.getState().importFiles(paths));
    return describe();
  },

  async add_clip({ mediaId }) {
    const clipId = uid();
    apply({ type: "addClip", clipId, mediaId });
    return { clipId };
  },

  async add_layer({ mediaId, time, track }) {
    return { clipId: place(mediaId, time, track) };
  },

  async split({ time }) {
    const targets = videoTrack(doc()).clips
      .filter((c) => time > c.start && time < c.start + c.duration)
      .map((c) => ({ clipId: c.id, newId: uid() }));
    apply({ type: "split", time, targets });
    return { clips: describe().tracks.find((t) => t.track === "utama")!.clips };
  },

  async trim({ clipId, edge, time }) {
    clip(clipId);
    apply({ type: "trim", clipId, edge, time });
    const after = clip(clipId);
    return { start: round(after.start), end: round(after.start + after.duration) };
  },

  async delete_clips({ clipIds }) {
    (clipIds as string[]).forEach(clip);
    apply({ type: "remove", clipIds });
    return { duration: round(docDuration(doc())) };
  },

  async move_clip({ clipId, toIndex }) {
    clip(clipId);
    apply({ type: "moveClip", clipId, toIndex });
    return { clips: describe().tracks.find((t) => t.track === "utama")!.clips };
  },

  async set_clip({ clipId, speed, ...patch }) {
    clip(clipId);
    const commands: Command[] = [];
    if (speed !== undefined) commands.push({ type: "setSpeed", clipIds: [clipId], speed });
    if (Object.keys(patch).length) commands.push({ type: "updateClips", clipIds: [clipId], patch });
    if (!commands.length) throw new Error("Tidak ada pengaturan yang diberikan.");
    apply(...commands);
    const sound = partnerOf(doc(), clipId);
    return { ...clip(clipId), ...(sound && { volume: sound.volume, muted: sound.muted }) };
  },

  async auto_caption() {
    const before = project().history;
    await reporting(() => useAutoCaption.getState().start());
    if (project().history === before) throw new Error("Caption tidak dibuat (dibatalkan, atau timeline belum bersuara).");
    return { captions: captions() };
  },

  async add_captions({ items }) {
    apply({ type: "addCaptions", items: items.map((i: object) => ({ ...i, id: uid() })), replace: false });
    return { captions: captions() };
  },

  async edit_captions({ edits }) {
    const commands = (edits as { clipId: string; text?: string; start?: number; end?: number }[]).flatMap((e) => {
      const current = clip(e.clipId);
      if (current.caption === undefined) throw new Error(`${e.clipId} bukan baris caption.`);
      const out: Command[] = [];
      // Waktu per kata tidak berlaku lagi kalau teksnya diganti.
      if (e.text !== undefined && e.text !== current.caption) {
        out.push({ type: "updateClips", clipIds: [e.clipId], patch: { caption: e.text, words: undefined } });
      }
      if (e.start !== undefined || e.end !== undefined) {
        out.push({ type: "setCaptionTime", clipId: e.clipId, start: e.start ?? current.start, end: e.end ?? current.start + current.duration });
      }
      return out;
    });
    apply(...commands);
    return { captions: captions() };
  },

  async add_text({ text, time, duration, y }) {
    const preset = TEXT_PRESETS[0];
    const clipId = uid();
    const add: Command = { type: "addText", clipId, time, y: y ?? preset.y, text: { ...preset.style, content: String(text) } };
    const length: Command[] = duration ? [{ type: "trim", clipId, edge: "end", time: time + duration }] : [];
    apply(add, ...length);
    return { clipId };
  },

  async voice_over({ texts, time, captions: withCaptions }) {
    project();
    const voice = useVoice.getState();
    await voice.loadProfiles();
    if (!useVoice.getState().voiceId) throw new Error("Belum ada profil suara. Pemilik membuatnya di menu Suara.");
    const parts = (texts as string[]).map((text) => ({ id: uid(), text }));
    apply({ type: "setVoiceParts", parts: [...doc().voice, ...parts] });
    const ids = parts.map((p) => p.id);
    await reporting(() => voice.generate(ids));
    const made = doc().voice.filter((p) => ids.includes(p.id) && p.audio);
    if (made.length !== parts.length) throw new Error("Sebagian voice over gagal dibuat.");
    const items = [];
    for (const part of made) items.push({ clipId: uid(), part: part.id, mediaId: (await addFile(part.audio!.path)).id });
    const lines = withCaptions === false ? [] : made.flatMap((p) => scriptCaptions(p.audio!).map((l) => ({ ...l, id: uid(), part: p.id })));
    apply({ type: "placeVoice", time, items, captions: lines });
    return { clipIds: items.map((i) => i.clipId), duration: round(docDuration(doc())) };
  },

  async sound_effect({ prompt, seconds, time }) {
    project();
    const { libraryDir, modelsDir } = settings();
    const [first] = await api.generateSfx(libraryDir, modelsDir, String(prompt), seconds ?? 2);
    await api.addSound({ libraryDir, source: first.path, name: String(prompt).slice(0, 40), kind: "efek", duration: first.duration, prompt });
    const saved = (await api.listSounds(libraryDir))[0];
    const media = await addFile(saved.file);
    return { clipId: place(media.id, time, "sfx"), libraryId: saved.id, duration: round(first.duration) };
  },

  async list_library() {
    const { libraryDir } = settings();
    return {
      aset: (await api.listAssets(libraryDir)).map((a) => ({ id: a.id, name: a.name, template: a.template, text: a.params.text, duration: a.duration, ratio: a.params.ratio })),
      audio: (await api.listSounds(libraryDir)).map((s) => ({ id: s.id, name: s.name, kind: s.kind, duration: round(s.duration) })),
    };
  },

  async use_library({ kind, id, time }) {
    project();
    const item = await libraryItem(kind, id);
    const media = await addFile(item.file);
    // Latar menutupi seluruh bingkai, jadi masuk baris utama.
    if ("template" in item && !TEMPLATES[item.template].alpha) {
      const clipId = uid();
      apply({ type: "addClip", clipId, mediaId: media.id });
      return { clipId, note: "Latar ditambahkan di ujung baris utama." };
    }
    return { clipId: place(media.id, time, "kind" in item ? (item.kind === "musik" ? "music" : "sfx") : undefined) };
  },

  async create_asset({ template, text, subtext, color, duration, time }) {
    const id = template as TemplateId;
    const info = TEMPLATES[id];
    if (!info) throw new Error("Template tidak dikenal.");
    const params: AssetProps = { ...info.defaults, ratio: doc().ratio };
    // Teks contoh di baris kedua tidak ikut kalau teks utamanya diisi.
    Object.assign(params, text !== undefined && { text, subtext: "" }, subtext !== undefined && { subtext }, color && { color }, duration && { duration });
    const asset = await api.renderAsset({
      libraryDir: settings().libraryDir, id: null, name: params.text || info.label, template: id, params, alpha: info.alpha,
    });
    return TOOLS.use_library({ kind: "aset", id: asset.id, time });
  },

  async delete_library_item({ kind, id }) {
    const item = await libraryItem(kind, id);
    if (!(await ask(`Asisten AI ingin menghapus "${item.name}" dari library beserta filenya. Project yang memakainya akan kehilangan file itu. Hapus?`))) {
      throw new Error("Pemilik menolak penghapusan.");
    }
    const { libraryDir } = settings();
    await (kind === "aset" ? api.deleteAsset(libraryDir, id) : api.deleteSound(libraryDir, id));
    return { deleted: item.name };
  },

  async export_video({ fileName, resolution, quality, srt }) {
    const open = project();
    if (useExport.getState().job?.status === "running") throw new Error("Masih ada render yang berjalan.");
    if (!docDuration(doc())) throw new Error("Timeline masih kosong.");
    const name = String(fileName).replace(/\.mp4$/i, "").trim();
    if (!name || /[\\/:*?"<>|]/.test(name)) throw new Error("Nama file tidak boleh berisi folder atau tanda khusus.");
    const missing = doc().media.filter((m) => open.missing.includes(m.path));
    if (missing.length) throw new Error(`File tidak ditemukan: ${missing.map((m) => m.name).join(", ")}`);
    const output = `${settings().outputDir}\\${name}.mp4`;
    const content = srt ? captionSrt(doc()) : "";
    const srtPath = output.replace(/\.mp4$/i, ".srt");
    for (const path of content ? [output, srtPath] : [output]) {
      if ((await api.fileExists(path)) && !(await ask(`Asisten AI ingin menimpa ${path}. Timpa?`))) {
        throw new Error("Pemilik menolak menimpa file.");
      }
    }
    const first = doc().media.find((m) => m.id === videoTrack(doc()).clips[0]?.mediaId);
    const fps = [24, 25, 30, 50, 60].reduce((a, b) => (Math.abs(b - (first?.fps || 30)) < Math.abs(a - (first?.fps || 30)) ? b : a));
    await renderProject(
      { resolution: resolution ?? 1080, fps, quality: quality ?? "standar", encoder: "nvenc", output },
      content ? { path: srtPath, content } : null,
    );
    useExport.getState().show();
    return { started: true, output };
  },

  async undo() {
    project();
    useStore.getState().undo();
    return { duration: round(docDuration(doc())) };
  },

  async redo() {
    project();
    useStore.getState().redo();
    return { duration: round(docDuration(doc())) };
  },
};

async function run({ id, name, args }: { id: number; name: string; args: unknown }) {
  useAssistant.setState({ used: true });
  let reply: string;
  try {
    if (!Object.hasOwn(TOOLS, name)) throw new Error(`Alat tidak dikenal: ${name}`);
    reply = JSON.stringify({ result: await TOOLS[name](args ?? {}) });
  } catch (error) {
    reply = JSON.stringify({ error: error instanceof Error ? error.message : String(error) });
  }
  await api.mcpReply(id, reply);
}

let listening: Promise<unknown> | undefined;

export function listenAssistant() {
  listening ??= listen<{ id: number; name: string; args: unknown }>("mcp-call", (e) => void run(e.payload));
  return listening;
}
