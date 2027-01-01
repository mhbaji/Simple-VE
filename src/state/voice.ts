import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { api } from "../api";
import type { VoiceProfile } from "../api";
import { setPreviewMuted } from "../audio";
import { scriptCaptions } from "../voiceScript";
import { useStore } from "./store";

const uid = () => crypto.randomUUID();

interface State {
  profiles: VoiceProfile[];
  voiceId: string;
  speed: number;
  captions: boolean;
  /** Bagian yang sedang dibuat ("profil" untuk profil suara) dan kemajuannya. */
  busy: { ids: string[]; progress: number } | null;
  /** Waktu mulai rekaman (Date.now) dan posisinya di timeline. */
  recording: { since: number; at: number } | null;
  loadProfiles: () => Promise<void>;
  addProfile: (source: string, name: string) => Promise<void>;
  generate: (ids: string[]) => Promise<void>;
  place: () => Promise<void>;
  cancel: () => Promise<void>;
  record: () => Promise<void>;
  stopRecording: () => void;
}

let recorder: MediaRecorder | null = null;

export const useVoice = create<State>((set, get) => {
  /** Jalankan pekerjaan AI sambil menampilkan kemajuan. */
  const work = async (ids: string[], job: () => Promise<void>) => {
    if (get().busy) return;
    set({ busy: { ids, progress: 0 } });
    const stop = await listen<number>("voice-progress", (e) => set({ busy: { ids, progress: e.payload } }));
    try {
      await job();
    } catch (e) {
      if (String(e) !== "Dibatalkan") useStore.getState().fail(e);
    } finally {
      stop();
      set({ busy: null });
    }
  };

  return {
    profiles: [],
    voiceId: "",
    speed: 1,
    captions: true,
    busy: null,
    recording: null,

    loadProfiles: async () => {
      const profiles = await api.listVoices(useStore.getState().settings!.libraryDir);
      const { voiceId } = get();
      set({ profiles, voiceId: profiles.some((p) => p.id === voiceId) ? voiceId : (profiles[0]?.id ?? "") });
    },

    addProfile: (source, name) =>
      work(["profil"], async () => {
        const { libraryDir, modelsDir } = useStore.getState().settings!;
        await api.createVoice(libraryDir, modelsDir, source, name);
        await get().loadProfiles();
      }),

    generate: (ids) =>
      work(ids, async () => {
        const { settings, open } = useStore.getState();
        const { voiceId, speed } = get();
        const parts = open!.history.doc.voice.filter((p) => ids.includes(p.id) && p.text.trim());
        if (!parts.length || !voiceId) return;
        const results = await api.speak(settings!.libraryDir, settings!.modelsDir, voiceId, parts.map((p) => p.text), speed);
        const now = useStore.getState().open;
        if (now?.dir !== open!.dir) return;
        const next = now.history.doc.voice.map((part) => {
          const i = parts.findIndex((p) => p.id === part.id);
          const r = results[i];
          if (!r?.path) return part;
          const audio = { path: r.path, duration: r.duration!, words: r.words ?? [], text: parts[i].text, voiceId, speed };
          return { ...part, audio };
        });
        useStore.getState().dispatch({ type: "setVoiceParts", parts: next });
        const failed = results.find((r) => r.error);
        if (failed) useStore.getState().fail(failed.error);
      }),

    place: async () => {
      const { open, time, addFile, dispatch, fail } = useStore.getState();
      const ready = open!.history.doc.voice.filter((p) => p.audio);
      const items: { clipId: string; part: string; mediaId: string }[] = [];
      for (const part of ready) {
        const media = await addFile(part.audio!.path);
        if (!media) return;
        items.push({ clipId: uid(), part: part.id, mediaId: media.id });
      }
      if (open!.history.doc.tracks.find((t) => t.kind === "voiceover")!.locked) return fail("Track voice over terkunci.");
      const captions = get().captions
        ? ready.flatMap((p) => scriptCaptions(p.audio!).map((line) => ({ ...line, id: uid(), part: p.id })))
        : [];
      dispatch({ type: "placeVoice", time, items, captions });
    },

    cancel: () => api.cancelTranscribe(),

    record: async () => {
      if (get().recording) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      const { time, open, setPlaying } = useStore.getState();
      const dir = open!.dir;
      const chunks: Blob[] = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setPreviewMuted(false);
        set({ recording: null });
        const store = useStore.getState();
        store.setPlaying(false);
        try {
          const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
          if (!bytes.length) return;
          const path = await api.saveRecording(store.settings!.libraryDir, Array.from(bytes));
          if (useStore.getState().open?.dir !== dir) return;
          const media = await store.addFile(path);
          if (media) store.dispatch({ type: "addVoiceClip", clipId: uid(), mediaId: media.id, start: time });
        } catch (e) {
          store.fail(e);
        }
      };
      recorder.start(1000);
      set({ recording: { since: Date.now(), at: time } });
      // Video tetap berjalan sebagai panduan, tanpa suara.
      setPreviewMuted(true);
      setPlaying(true);
    },

    stopRecording: () => {
      if (recorder?.state === "recording") recorder.stop();
    },
  };
});
