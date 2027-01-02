import { create } from "zustand";
import { api } from "../api";
import { speechClips } from "../ducking";
import type { Levels } from "../ducking";
import type { Cache, Clip, Media, Project, Ratio, Settings, TextStyle, TrackKind } from "../types";
import { docDuration, emptyDoc, newHistory, normalizeDoc, redo, run, undo, videoTrack } from "./commands";
import type { Command, History } from "./commands";
import type { Heard } from "../captionAuto";
import { captionClips } from "./captions";
import { partnerOf } from "./tracks";

interface Open {
  dir: string;
  name: string;
  history: History;
  cache: Record<string, Cache>;
  autoCaption: boolean;
  heard: Heard;
  /** Path file asli yang tidak ditemukan. */
  missing: string[];
}

export const cacheKey = (m: Media) => (m.rev ? `${m.id}-${m.rev}` : m.id);

const FREEZE_SECONDS = 3;
const uid = () => crypto.randomUUID();

type SaveState = "tersimpan" | "menyimpan" | "gagal";

interface State {
  settings: Settings | null;
  open: Open | null;
  save: SaveState;
  error: string | null;
  /** Id media yang proxy-nya sedang dibuat. */
  busy: string[];
  time: number;
  /** Naik setiap kali posisi digeser pengguna, bukan oleh pemutaran. */
  seekId: number;
  playing: boolean;
  selected: string[];
  snapping: boolean;
  zoom: number; // piksel per detik di timeline
  clipboard: { trackId: string; kind: TrackKind; clip: Clip }[];
  /** Tingkat suara file yang dipakai untuk mengecilkan musik. */
  levels: Levels;
  ensureLevels: () => Promise<void>;
  addText: (style: TextStyle, y: number) => void;
  addLayer: (mediaId: string, track?: "music" | "sfx") => void;

  init: () => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  createProject: (name: string, ratio: Ratio) => Promise<void>;
  openProject: (dir: string) => Promise<void>;
  closeProject: () => Promise<boolean>;
  /** `group` sama berturut-turut digabung jadi satu langkah undo (geseran slider). */
  dispatch: (cmd: Command, group?: string) => void;
  endGroup: () => void;
  /** Keadaan auto caption; di luar undo, supaya caption yang di-undo tidak langsung dibuat lagi. */
  setAuto: (patch: Partial<Pick<Open, "autoCaption" | "heard">>) => void;
  toggleAutoCaption: () => void;
  togglePlay: () => void;
  splitAtPlayhead: () => void;
  removeSelected: () => void;
  duplicateSelected: () => void;
  copySelected: () => void;
  paste: () => void;
  freezeAtPlayhead: () => void;
  flipSelected: () => void;
  unlinkSelected: () => void;
  relink: (mediaId: string, path: string) => Promise<void>;
  undo: () => void;
  redo: () => void;
  saveNow: () => Promise<boolean>;
  importFiles: (paths: string[]) => Promise<void>;
  /** Daftarkan satu file sebagai media project; null jika gagal atau project sudah berganti. */
  addFile: (path: string) => Promise<Media | null>;
  requestProxy: (media: Media) => void;
  seek: (time: number) => void;
  setPlaying: (playing: boolean) => void;
  fail: (error: unknown) => void;
}

let saveTimer: number | undefined;
let saveQueue: Promise<unknown> = Promise.resolve();
let proxyQueue: Promise<unknown> = Promise.resolve();

let lastGroup: string | null = null;

const pendingLevels = new Map<string, Promise<void>>();

export const useStore = create<State>((set, get) => {
  const toProject = (open: Open): Project => ({
    version: 2,
    name: open.name,
    ratio: open.history.doc.ratio,
    updatedAt: Date.now(),
    doc: open.history.doc,
    cache: open.cache,
    autoCaption: open.autoCaption,
    heard: open.heard,
  });

  const scheduleSave = () => {
    window.clearTimeout(saveTimer);
    set({ save: "menyimpan" });
    saveTimer = window.setTimeout(() => void get().saveNow(), 300);
  };

  const change = (next: (h: History) => History) => {
    const { open, time } = get();
    if (!open) return;
    const history = next(open.history);
    if (history === open.history) return;
    const ids = new Set(history.doc.tracks.flatMap((t) => t.clips.map((c) => c.id)));
    set({
      open: { ...open, history },
      selected: get().selected.filter((id) => ids.has(id)),
      time: Math.min(time, docDuration(history.doc)),
      seekId: get().seekId + 1,
    });
    scheduleSave();
    void get().ensureLevels();
  };

  /** Simpan hasil turunan hanya jika project yang sama masih terbuka. */
  const setCache = (dir: string, mediaId: string, patch: Cache) => {
    const { open } = get();
    if (open?.dir !== dir) return;
    const cache = { ...open.cache, [mediaId]: { ...open.cache[mediaId], ...patch } };
    set({ open: { ...open, cache } });
    scheduleSave();
  };

  const prepare = (dir: string, media: Media) => {
    const key = cacheKey(media);
    const cache = get().open?.cache[key];
    if (media.kind !== "audio" && !cache?.thumb) {
      api
        .makeThumbnail(dir, key, media.path, media.duration)
        .then((thumb) => setCache(dir, key, { thumb }))
        .catch(get().fail);
    }
    if (media.kind === "video" && !cache?.proxy && (media.needsProxy || (media.heavy && get().settings?.useProxy))) {
      get().requestProxy(media);
    }
  };

  /** Klip terpilih beserta barisnya. */
  const selection = (ids = get().selected) =>
    (get().open?.history.doc.tracks ?? []).flatMap((t) =>
      t.clips.filter((c) => ids.includes(c.id)).map((clip) => ({ trackId: t.id, kind: t.kind, main: !!t.main, clip })),
    );

  /** Klip yang dilewati playhead: yang dipilih, atau klip video jika tidak ada. */
  const atPlayhead = () => {
    const { open, time, selected } = get();
    const tracks = open?.history.doc.tracks ?? [];
    const under = (c: Clip) => time > c.start && time < c.start + c.duration;
    const chosen = tracks.flatMap((t) => t.clips).filter((c) => selected.includes(c.id) && under(c));
    return chosen.length ? chosen : open ? videoTrack(open.history.doc).clips.filter(under) : [];
  };

  const show = async (dir: string, project: Project) => {
    project = { ...project, doc: normalizeDoc(project.doc) };
    const media = project.doc.media;
    const cached = Object.values(project.cache).flatMap((c) => [c.thumb, c.proxy]);
    const unavailable = new Set(
      await api.allowFiles([...media.map((m) => m.path), ...cached.filter((p): p is string => !!p)]),
    );
    const cache: Record<string, Cache> = {};
    for (const [id, c] of Object.entries(project.cache)) {
      cache[id] = {
        thumb: c.thumb && !unavailable.has(c.thumb) ? c.thumb : undefined,
        proxy: c.proxy && !unavailable.has(c.proxy) ? c.proxy : undefined,
      };
    }
    const missing = media.filter((m) => unavailable.has(m.path)).map((m) => m.path);
    lastGroup = null;
    set({
      open: {
        dir, name: project.name, history: newHistory(project.doc), cache, missing,
        autoCaption: !!project.autoCaption, heard: project.heard ?? {},
      },
      save: "tersimpan",
      error: null,
      time: 0,
      seekId: get().seekId + 1,
      playing: false,
      selected: [],
      busy: [],
    });
    await api.setSession({ dir, name: project.name });
    void get().ensureLevels();
    media.filter((m) => !missing.includes(m.path)).forEach((m) => prepare(dir, m));
  };

  return {
    settings: null,
    open: null,
    save: "tersimpan",
    error: null,
    busy: [],
    time: 0,
    seekId: 0,
    playing: false,
    selected: [],
    snapping: true,
    zoom: 20,
    clipboard: [],
    levels: {},

    fail: (error) => set({ error: String(error) }),

    init: async () => {
      set({ settings: await api.getSettings() });
    },

    updateSettings: async (patch) => {
      const settings = { ...get().settings!, ...patch };
      set({ settings });
      await api.saveSettings(settings).catch(get().fail);
    },

    createProject: async (name, ratio) => {
      const stamp = new Date().toISOString().slice(0, 10);
      const dir = `${get().settings!.projectsDir}\\${stamp}-${crypto.randomUUID().slice(0, 8)}`;
      const project: Project = {
        version: 2,
        name,
        ratio,
        updatedAt: Date.now(),
        doc: emptyDoc(ratio),
        cache: {},
      };
      await api.saveProject(dir, project);
      await show(dir, project);
    },

    openProject: async (dir) => {
      await show(dir, await api.loadProject(dir));
    },

    closeProject: async () => {
      // Jangan buang perubahan jika penyimpanan gagal.
      if (get().save !== "tersimpan" && !(await get().saveNow())) return false;
      await api.setSession(null);
      set({ open: null, playing: false, selected: [], error: null, busy: [] });
      return true;
    },

    dispatch: (cmd, group) => {
      const merge = !!group && group === lastGroup;
      change((h) => run(h, cmd, merge));
      lastGroup = group ?? null;
    },
    endGroup: () => {
      lastGroup = null;
    },
    setAuto: (patch) => {
      const { open } = get();
      if (!open) return;
      set({ open: { ...open, ...patch } });
      scheduleSave();
    },
    toggleAutoCaption: () => {
      const { open } = get();
      if (!open) return;
      const on = !open.autoCaption;
      // Dinyalakan saat belum ada caption sama sekali: dengarkan lagi dari awal.
      const fresh = on && !captionClips(open.history.doc).length;
      get().setAuto({ autoCaption: on, ...(fresh && { heard: {} }) });
    },
    undo: () => {
      lastGroup = null;
      change(undo);
    },
    redo: () => {
      lastGroup = null;
      change(redo);
    },

    togglePlay: () => {
      const { open, playing, time } = get();
      if (!open) return;
      const end = docDuration(open.history.doc);
      if (!playing && time >= end - 0.05) get().seek(0);
      set({ playing: !playing && end > 0 });
    },

    splitAtPlayhead: () => {
      const targets = atPlayhead().map((c) => ({ clipId: c.id, newId: uid() }));
      get().dispatch({ type: "split", time: get().time, targets });
    },
    removeSelected: () => get().dispatch({ type: "remove", clipIds: get().selected }),
    duplicateSelected: () => {
      const targets = selection().map(({ clip }) => ({ clipId: clip.id, newId: uid() }));
      get().dispatch({ type: "duplicate", targets });
      set({ selected: targets.map((t) => t.newId) });
    },
    copySelected: () => {
      const doc = get().open?.history.doc;
      if (!doc) return;
      // Suara pasangan ikut disalin.
      const ids = get().selected.flatMap((id) => [id, partnerOf(doc, id)?.id ?? id]);
      const items = selection(ids).map(({ trackId, kind, clip }) => ({ trackId, kind, clip }));
      if (items.length) set({ clipboard: items });
    },
    paste: () => {
      const links = new Map<string, string>();
      const pictures = get().clipboard.filter((i) => i.kind === "visual").map(({ clip, ...rest }) => {
        const id = uid();
        if (clip.link) links.set(clip.link, id);
        return { ...rest, clip: { ...clip, id, link: clip.link && id } };
      });
      const sounds = get().clipboard.filter((i) => i.kind === "audio").map(({ clip, ...rest }) => {
        const link = clip.link ? links.get(clip.link) : undefined;
        return { ...rest, clip: { ...clip, id: link ? `${link}-suara` : uid(), link } };
      });
      const items = [...pictures, ...sounds];
      if (!items.length) return;
      get().dispatch({ type: "paste", time: get().time, items });
      set({ selected: (pictures.length ? pictures : sounds).map((i) => i.clip.id) });
    },
    freezeAtPlayhead: () =>
      get().dispatch({ type: "freeze", time: get().time, ids: [uid(), uid()], duration: FREEZE_SECONDS }),
    flipSelected: () => {
      const items = selection().filter((i) => i.kind === "visual" && i.clip.mediaId && !i.clip.text);
      if (!items.length) return;
      get().dispatch({ type: "updateClips", clipIds: items.map((i) => i.clip.id), patch: { flip: !items[0].clip.flip } });
    },
    unlinkSelected: () => get().dispatch({ type: "unlink", clipIds: get().selected }),

    ensureLevels: async () => {
      const doc = get().open?.history.doc;
      if (!doc?.tracks.some((t) => t.clips.some((c) => c.role === "music" && c.duck))) return;
      const jobs = speechClips(doc)
        .map(({ media }) => media.path)
        .filter((path) => !get().levels[path] && !get().open?.missing.includes(path))
        .map((path) => {
          let job = pendingLevels.get(path);
          if (!job) {
            job = api
              .audioLevels(path)
              .then((values) => set({ levels: { ...get().levels, [path]: values } }))
              .catch((e) => get().fail(`Suara tidak bisa dianalisis: ${e}`))
              .finally(() => pendingLevels.delete(path));
            pendingLevels.set(path, job);
          }
          return job;
        });
      await Promise.all(jobs);
    },

    addText: (style, y) => {
      const id = uid();
      get().dispatch({ type: "addText", clipId: id, time: get().time, text: style, y });
      set({ selected: [id], playing: false });
    },
    addLayer: (mediaId, track) => {
      const id = uid();
      get().dispatch({ type: "addLayer", clipId: id, mediaId, time: get().time, track });
      set({ selected: [id] });
    },

    relink: async (mediaId, path) => {
      const { open } = get();
      const old = open?.history.doc.media.find((m) => m.id === mediaId);
      if (!open || !old) return;
      const info = await api.probeMedia(path);
      if (info.kind !== old.kind) throw new Error(`${info.name} bukan jenis file yang sama dengan ${old.name}.`);
      const needed = Math.max(
        0,
        ...open.history.doc.tracks
          .flatMap((t) => t.clips)
          .filter((c) => c.mediaId === mediaId)
          .map((c) => c.in + (c.freeze ? 0 : c.duration * c.speed)),
      );
      if (info.kind !== "image" && info.duration + 0.05 < needed) {
        throw new Error(`${info.name} lebih pendek daripada bagian yang dipakai di timeline.`);
      }
      await api.allowFiles([info.path]);
      if (get().open?.dir !== open.dir) return;
      const media: Media = { ...info, id: mediaId, rev: Date.now() };
      get().dispatch({ type: "relinkMedia", media });
      prepare(open.dir, media);
    },

    saveNow: async () => {
      window.clearTimeout(saveTimer);
      const { open } = get();
      if (!open) return true;
      const project = toProject(open);
      const job = saveQueue.then(() => api.saveProject(open.dir, project));
      saveQueue = job.catch(() => {});
      try {
        await job;
        // Ada perubahan baru selama menulis: biarkan jadwal berikutnya yang menandai selesai.
        const now = get().open;
        if (now?.history === open.history && now.cache === open.cache) set({ save: "tersimpan" });
        return true;
      } catch (e) {
        set({ save: "gagal", error: `Project gagal disimpan: ${e}` });
        return false;
      }
    },

    addFile: async (path) => {
      const dir = get().open?.dir;
      await get().importFiles([path]);
      const open = get().open;
      if (!open || open.dir !== dir) return null;
      return open.history.doc.media.find((m) => m.path.toLowerCase() === path.toLowerCase()) ?? null;
    },

    importFiles: async (paths) => {
      const dir = get().open?.dir;
      if (!dir) return;
      const errors: string[] = [];
      const media: Media[] = [];
      for (const path of paths) {
        try {
          media.push({ id: crypto.randomUUID(), ...(await api.probeMedia(path)) });
        } catch (e) {
          errors.push(String(e));
        }
      }
      await api.allowFiles(media.map((m) => m.path));
      if (get().open?.dir !== dir) return;
      get().dispatch({ type: "addMedia", media });
      const doc = get().open!.history.doc;
      media.filter((m) => doc.media.some((d) => d.id === m.id)).forEach((m) => prepare(dir, m));
      // Timeline kosong: langsung taruh video pertama supaya preview terisi.
      const first = doc.media.find((m) => m.kind === "video" && media.some((n) => n.id === m.id));
      if (first && videoTrack(doc).clips.length === 0) {
        get().dispatch({ type: "addClip", clipId: crypto.randomUUID(), mediaId: first.id });
      }
      set({ error: errors.length ? errors.join("\n") : null });
    },

    requestProxy: (media) => {
      const dir = get().open?.dir;
      if (!dir || get().busy.includes(media.id)) return;
      set({ busy: [...get().busy, media.id] });
      // Satu per satu supaya PC tidak terbebani.
      proxyQueue = proxyQueue.then(async () => {
        if (get().open?.dir !== dir) return;
        try {
          const key = cacheKey(media);
          setCache(dir, key, { proxy: await api.makeProxy(dir, key, media.path) });
        } catch (e) {
          get().fail(`Proxy ${media.name} gagal dibuat: ${e}`);
        }
        set({ busy: get().busy.filter((id) => id !== media.id) });
      });
    },

    seek: (time) => {
      const { open } = get();
      const end = open ? docDuration(open.history.doc) : 0;
      set({ time: Math.max(0, Math.min(time, end)), seekId: get().seekId + 1 });
    },

    setPlaying: (playing) => set({ playing }),
  };
});
