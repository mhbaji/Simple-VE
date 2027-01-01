import { create } from "zustand";
import { api } from "../api";
import type { Cache, Media, Project, Ratio, Settings } from "../types";
import { docDuration, emptyDoc, newHistory, redo, run, undo, videoTrack } from "./commands";
import type { Command, History } from "./commands";

interface Open {
  dir: string;
  name: string;
  history: History;
  cache: Record<string, Cache>;
  /** Id media yang file aslinya tidak ditemukan. */
  missing: string[];
}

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
  selected: string | null;

  init: () => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  createProject: (name: string, ratio: Ratio) => Promise<void>;
  openProject: (dir: string) => Promise<void>;
  closeProject: () => Promise<boolean>;
  dispatch: (cmd: Command) => void;
  undo: () => void;
  redo: () => void;
  saveNow: () => Promise<boolean>;
  importFiles: (paths: string[]) => Promise<void>;
  requestProxy: (media: Media) => void;
  seek: (time: number) => void;
  setPlaying: (playing: boolean) => void;
  fail: (error: unknown) => void;
}

let saveTimer: number | undefined;
let saveQueue: Promise<unknown> = Promise.resolve();
let proxyQueue: Promise<unknown> = Promise.resolve();

export const useStore = create<State>((set, get) => {
  const toProject = (open: Open): Project => ({
    version: 1,
    name: open.name,
    ratio: open.history.doc.ratio,
    updatedAt: Date.now(),
    doc: open.history.doc,
    cache: open.cache,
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
    set({
      open: { ...open, history },
      time: Math.min(time, docDuration(history.doc)),
      seekId: get().seekId + 1,
    });
    scheduleSave();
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
    const cache = get().open?.cache[media.id];
    if (!cache?.thumb) {
      api
        .makeThumbnail(dir, media.id, media.path, media.duration)
        .then((thumb) => setCache(dir, media.id, { thumb }))
        .catch(get().fail);
    }
    if (!cache?.proxy && (media.needsProxy || (media.heavy && get().settings?.useProxy))) {
      get().requestProxy(media);
    }
  };

  const show = async (dir: string, project: Project) => {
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
    const missing = media.filter((m) => unavailable.has(m.path)).map((m) => m.id);
    set({
      open: { dir, name: project.name, history: newHistory(project.doc), cache, missing },
      save: "tersimpan",
      error: null,
      time: 0,
      seekId: get().seekId + 1,
      playing: false,
      selected: null,
      busy: [],
    });
    await api.setSession({ dir, name: project.name });
    media.filter((m) => !missing.includes(m.id)).forEach((m) => prepare(dir, m));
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
    selected: null,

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
        version: 1,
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
      set({ open: null, playing: false, selected: null, error: null, busy: [] });
      return true;
    },

    dispatch: (cmd) => change((h) => run(h, cmd)),
    undo: () => change(undo),
    redo: () => change(redo),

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
      const first = doc.media.find((m) => media.some((n) => n.id === m.id));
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
          setCache(dir, media.id, { proxy: await api.makeProxy(dir, media.id, media.path) });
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
