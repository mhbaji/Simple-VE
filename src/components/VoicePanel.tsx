import { ask } from "../state/confirm";
import { convertFileSrc } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { short } from "../format";
import { EXTENSIONS } from "../relink";
import { useStore } from "../state/store";
import { useVoice } from "../state/voice";
import type { VoicePart } from "../types";

const uid = () => crypto.randomUUID();

function isReady(part: VoicePart, voiceId: string, speed: number) {
  return part.audio?.text === part.text && part.audio.voiceId === voiceId && part.audio.speed === speed;
}

export function VoicePanel({ onRecord }: { onRecord: () => void }) {
  const parts = useStore((s) => s.open)!.history.doc.voice;
  const { dispatch, endGroup, fail } = useStore.getState();
  const { voiceId, speed, busy, generate } = useVoice();
  const [draft, setDraft] = useState("");
  const player = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => player.current?.pause(), []);

  const save = (next: VoicePart[], group?: string) => dispatch({ type: "setVoiceParts", parts: next }, group);
  const add = () => {
    // Paragraf yang ditempel sekaligus menjadi beberapa bagian.
    const texts = draft.split(/\n+/).map((t) => t.trim()).filter(Boolean);
    if (!texts.length) return;
    save([...parts, ...texts.map((text) => ({ id: uid(), text }))]);
    setDraft("");
  };
  const listen = async (path: string) => {
    await api.allowFiles([path]);
    player.current?.pause();
    player.current = new Audio(convertFileSrc(path));
    await player.current.play();
  };

  return (
    <section className="voice">
      <h2>Voice over dengan suara saya</h2>
      <ol>
        {parts.map((part, i) => {
          const working = busy?.ids.includes(part.id);
          const ready = isReady(part, voiceId, speed);
          return (
            <li key={part.id}>
              <span className="muted">{i + 1}</span>
              <textarea aria-label={`Naskah bagian ${i + 1}`} rows={1} value={part.text} disabled={working}
                onChange={(e) => save(parts.map((p) => (p === part ? { ...p, text: e.target.value } : p)), `naskah:${part.id}`)}
                onBlur={endGroup} />
              <span className="muted">
                {working ? "membuat…" : ready ? `${short(part.audio!.duration)} · siap` : part.audio ? "sudah diubah" : "belum dibuat"}
              </span>
              {part.audio && <button onClick={() => listen(part.audio!.path).catch(fail)}>Dengarkan</button>}
              <button disabled={!!busy || !voiceId || !part.text.trim()} onClick={() => void generate([part.id])}>
                {part.audio ? "Ulangi" : "Generate"}
              </button>
              <button aria-label={`Hapus bagian ${i + 1}`} title="Hapus bagian" disabled={working}
                onClick={() => save(parts.filter((p) => p !== part))}>✕</button>
            </li>
          );
        })}
      </ol>
      <textarea className="draft" rows={3} value={draft} onChange={(e) => setDraft(e.target.value)}
        placeholder="Ketik atau tempel naskah bagian berikutnya. Tiap baris menjadi satu bagian." />
      <div className="actions">
        <button disabled={!draft.trim()} onClick={add}>Tambah bagian</button>
        <button onClick={onRecord}>Rekam di timeline</button>
      </div>
    </section>
  );
}

export function VoiceSidePanel() {
  const parts = useStore((s) => s.open)!.history.doc.voice;
  const settings = useStore((s) => s.settings)!;
  const { fail } = useStore.getState();
  const { profiles, voiceId, speed, captions, busy, loadProfiles, addProfile, generate, place, cancel } = useVoice();
  const [name, setName] = useState("Suara saya");

  useEffect(() => {
    loadProfiles().catch(fail);
  }, [settings.libraryDir]);

  const pending = parts.filter((p) => p.text.trim() && !isReady(p, voiceId, speed));
  const pick = async () => {
    const source = await openDialog({ filters: [{ name: "Rekaman suara", extensions: [...EXTENSIONS.audio, "webm"] }] });
    if (source) await addProfile(source, name.trim() || "Suara saya");
  };
  const remove = async (id: string, label: string) => {
    if (!(await ask(`Hapus profil suara "${label}"?`))) return;
    await api.deleteVoice(settings.libraryDir, id);
    await loadProfiles();
  };

  return (
    <aside className="inspector">
      <h2>Profil suara</h2>
      {profiles.map((p) => (
        <div key={p.id} className="actions">
          <button className="profile" aria-pressed={p.id === voiceId} title={p.referenceText}
            onClick={() => useVoice.setState({ voiceId: p.id })}>
            <b>{p.name}</b><span className="muted">OmniVoice · tersimpan di PC</span>
          </button>
          <button aria-label={`Hapus profil ${p.name}`} onClick={() => remove(p.id, p.name).catch(fail)}>✕</button>
        </div>
      ))}
      <label className="field">
        Nama profil baru
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <button disabled={!!busy} onClick={() => pick().catch(fail)}>Buat dari rekaman…</button>
      <p className="muted">Rekaman 5–30 detik, hanya suara Anda sendiri.</p>
      <label className="slider">
        <span><span>Kecepatan bicara</span><span>{speed.toFixed(1).replace(".", ",")}x</span></span>
        <input type="range" aria-label="Kecepatan bicara" min={0.7} max={1.3} step={0.1} value={speed}
          onChange={(e) => useVoice.setState({ speed: +e.target.value })} />
      </label>
      <label className="check">
        <input type="checkbox" checked={captions} onChange={(e) => useVoice.setState({ captions: e.target.checked })} />
        Buat caption dari naskah
      </label>
      <div className="spacer" />
      {busy && (
        <>
          <span>{busy.ids[0] === "profil" ? "Menyiapkan profil…" : "Membuat suara…"}
            <progress max={1} value={busy.progress} /></span>
          <button onClick={() => void cancel()}>Batalkan</button>
        </>
      )}
      <button disabled={!!busy || !voiceId || !pending.length} onClick={() => void generate(pending.map((p) => p.id))}>
        Generate semua
      </button>
      <button className="primary" disabled={!!busy || !parts.some((p) => p.audio)} onClick={() => place().catch(fail)}>
        Taruh di timeline
      </button>
    </aside>
  );
}
