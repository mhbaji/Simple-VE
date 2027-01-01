// Buat efek suara dan library audio (semua project).
import { ask } from "../state/confirm";
import { convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { Sound } from "../api";
import { short } from "../format";
import { EXTENSIONS } from "../relink";
import { useStore } from "../state/store";

interface Draft {
  path: string;
  duration: number;
  prompt: string;
  saved?: boolean;
}

// Variasi yang belum disimpan tetap ada saat pindah halaman.
let lastDrafts: Draft[] = [];

export function AudioPanel() {
  const library = useStore((s) => s.settings)!.libraryDir;
  const { fail } = useStore.getState();
  const [prompt, setPrompt] = useState("");
  const [seconds, setSeconds] = useState(2);
  const [drafts, setDrafts] = useState(lastDrafts);
  const [sounds, setSounds] = useState<Sound[]>([]);
  const [search, setSearch] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [playing, setPlaying] = useState("");
  const player = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    lastDrafts = drafts;
  }, [drafts]);
  useEffect(() => () => player.current?.pause(), []);

  const load = async () => setSounds(await api.listSounds(library));
  useEffect(() => {
    load().catch(fail);
  }, [library]);

  const play = async (path: string) => {
    player.current?.pause();
    if (playing === path) return setPlaying("");
    await api.allowFiles([path]);
    player.current = new Audio(convertFileSrc(path));
    player.current.onended = () => setPlaying("");
    setPlaying(path);
    await player.current.play();
  };
  const playButton = (path: string, label: string) => (
    <button aria-label={`${playing === path ? "Hentikan" : "Putar"} ${label}`} onClick={() => play(path).catch(fail)}>
      {playing === path ? "■" : "▶"}
    </button>
  );

  const generate = async () => {
    const { settings } = useStore.getState();
    const text = prompt.trim();
    setProgress(0);
    player.current?.pause();
    setPlaying("");
    const stop = await listen<number>("sfx-progress", (e) => setProgress(e.payload));
    try {
      const made = await api.generateSfx(library, settings!.modelsDir, text, seconds);
      setDrafts(made.map((d) => ({ ...d, prompt: text })));
    } catch (e) {
      if (String(e) !== "Dibatalkan") fail(e);
    } finally {
      stop();
      setProgress(null);
    }
  };

  const save = async (draft: Draft) => {
    await api.addSound({
      libraryDir: library, source: draft.path, name: draft.prompt.slice(0, 40), kind: "efek",
      duration: draft.duration, prompt: draft.prompt,
    });
    setDrafts((list) => list.map((d) => (d.path === draft.path ? { ...d, saved: true } : d)));
    await load();
  };

  const importFile = async () => {
    const source = await openDialog({ filters: [{ name: "Audio", extensions: EXTENSIONS.audio }] });
    if (!source) return;
    const info = await api.probeMedia(source);
    if (info.kind !== "audio") throw new Error(`${info.name} bukan file audio.`);
    // Pendek dianggap efek, panjang dianggap musik; bisa diganti lewat daftar.
    await api.addSound({
      libraryDir: library, source, name: info.name.replace(/\.[^.]+$/, ""),
      kind: info.duration > 30 ? "musik" : "efek", duration: info.duration, prompt: "",
    });
    await load();
  };

  const use = async (sound: Sound) => {
    await api.allowFiles([sound.file]);
    const media = await useStore.getState().addFile(sound.file);
    if (media) useStore.getState().addLayer(media.id, sound.kind === "musik" ? "music" : "sfx");
  };

  const rename = async (sound: Sound, name: string) => {
    if (name.trim() && name.trim() !== sound.name) {
      await api.renameSound(library, sound.id, name.trim());
      await load();
    }
  };
  const remove = async (sound: Sound) => {
    if (!(await ask(`Hapus "${sound.name}" dari library? Project yang memakainya akan kehilangan filenya.`))) return;
    await api.deleteSound(library, sound.id);
    await load();
  };

  const shown = sounds.filter((s) => `${s.name} ${s.prompt}`.toLowerCase().includes(search.toLowerCase()));

  return (
    <section className="audio-page">
      <h2>Audio</h2>
      <h3>Buat efek suara</h3>
      <form className="actions" onSubmit={(e) => { e.preventDefault(); if (prompt.trim() && progress === null) void generate(); }}>
        <input className="grow" aria-label="Deskripsi suara" value={prompt} onChange={(e) => setPrompt(e.target.value)}
          placeholder="Deskripsi dalam bahasa Inggris, misalnya: short soft whoosh" />
        <select aria-label="Durasi efek" value={seconds} onChange={(e) => setSeconds(+e.target.value)}>
          {[1, 2, 3, 5, 10, 20].map((s) => <option key={s} value={s}>{s} detik</option>)}
        </select>
        <button className="primary" disabled={progress !== null || !prompt.trim()}>Generate</button>
      </form>
      {progress !== null && (
        <div className="actions">
          <span>Membuat efek…</span>
          <progress className="grow" max={1} value={progress} />
          <button onClick={() => void api.cancelTranscribe()}>Batalkan</button>
        </div>
      )}
      <ul>
        {drafts.map((d, i) => (
          <li key={d.path}>
            {playButton(d.path, `variasi ${i + 1}`)}
            <span className="grow">Variasi {i + 1} <span className="muted">· {d.prompt}</span></span>
            <span className="muted">{d.duration.toFixed(1)} dtk</span>
            <button disabled={d.saved} onClick={() => save(d).catch(fail)}>{d.saved ? "Tersimpan" : "Simpan"}</button>
          </li>
        ))}
      </ul>
      <div className="actions">
        <h3 className="grow">Library audio (semua project)</h3>
        <input placeholder="Cari audio" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button onClick={() => importFile().catch(fail)}>Impor file audio</button>
      </div>
      <ul>
        {shown.map((s) => (
          <li key={s.id}>
            {playButton(s.file, s.name)}
            <input className="grow name" aria-label={`Nama ${s.name}`} defaultValue={s.name} title={s.prompt || s.name}
              onBlur={(e) => rename(s, e.target.value).catch(fail)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
            <span className="muted">{s.kind === "musik" ? "Musik" : "Efek"} · {short(s.duration)}</span>
            <button onClick={() => use(s).catch(fail)}>Pakai</button>
            <button aria-label={`Hapus ${s.name}`} title="Hapus dari library" onClick={() => remove(s).catch(fail)}>✕</button>
          </li>
        ))}
      </ul>
      {!shown.length && <p className="muted">{sounds.length ? "Tidak ada yang cocok." : "Library audio masih kosong."}</p>}
    </section>
  );
}
