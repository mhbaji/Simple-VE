// Library aset (semua project) dan editor template.
import { ask } from "../state/confirm";
import { Player } from "@remotion/player";
import { convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { FPS, frameOf, TEMPLATES } from "../../remotion/templates";
import type { AssetProps, TemplateId } from "../../remotion/templates";
import { api } from "../api";
import type { Asset } from "../api";
import { short } from "../format";
import { useStore } from "../state/store";

interface Draft {
  /** null = belum disimpan. */
  id: string | null;
  name: string;
  template: TemplateId;
  params: AssetProps;
}

const fromAsset = (a: Asset): Draft => ({ id: a.id, name: a.name, template: a.template, params: a.params });

export function AssetPanel({ onUsed }: { onUsed: () => void }) {
  const settings = useStore((s) => s.settings)!;
  const ratio = useStore((s) => s.open)!.history.doc.ratio;
  const { fail } = useStore.getState();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const library = settings.libraryDir;

  const load = async () => {
    const list = await api.listAssets(library);
    await api.allowFiles(list.flatMap((a) => [a.file, a.poster]));
    setAssets(list);
  };
  useEffect(() => {
    load().catch(fail);
  }, [library]);

  const saved = assets.find((a) => a.id === draft?.id);
  const dirty = !saved || saved.template !== draft!.template || JSON.stringify(saved.params) !== JSON.stringify(draft!.params);
  const template = draft && TEMPLATES[draft.template];
  const set = (patch: Partial<AssetProps>) => setDraft({ ...draft!, params: { ...draft!.params, ...patch } });

  const start = (id: TemplateId) =>
    setDraft({ id: null, name: TEMPLATES[id].label, template: id, params: { ...TEMPLATES[id].defaults, ratio } });

  const render = async (): Promise<Asset | null> => {
    setProgress(0);
    const stop = await listen<number>("asset-progress", (e) => setProgress(e.payload));
    try {
      const asset = await api.renderAsset({
        libraryDir: library, id: draft!.id, name: draft!.name.trim() || template!.label,
        template: draft!.template, params: draft!.params, alpha: template!.alpha,
      });
      await load();
      setDraft(fromAsset(asset));
      return asset;
    } catch (e) {
      if (String(e) !== "Dibatalkan") fail(e);
      return null;
    } finally {
      stop();
      setProgress(null);
    }
  };

  const use = async () => {
    const asset = dirty ? await render() : saved!;
    if (!asset) return;
    await api.allowFiles([asset.file]);
    const media = await useStore.getState().addFile(asset.file);
    if (!media) return;
    const store = useStore.getState();
    // Latar menutupi seluruh bingkai, jadi masuk track video; lainnya ditumpuk.
    if (TEMPLATES[asset.template].alpha) store.addLayer(media.id);
    else store.dispatch({ type: "addClip", clipId: crypto.randomUUID(), mediaId: media.id });
    onUsed();
  };

  const rename = async () => {
    if (saved && draft!.name.trim() && draft!.name !== saved.name) {
      await api.renameAsset(library, saved.id, draft!.name.trim());
      await load();
    }
  };

  const remove = async () => {
    if (!(await ask(`Hapus aset "${saved!.name}"? Project yang memakainya akan kehilangan filenya.`))) return;
    await api.deleteAsset(library, saved!.id);
    setDraft(null);
    await load();
  };

  const shown = assets.filter((a) => `${a.name} ${a.params.text}`.toLowerCase().includes(search.toLowerCase()));
  const size = draft && frameOf(draft.params.ratio);

  return (
    <>
      <section className="assets">
        <div className="actions">
          <h2>Library aset (semua project)</h2>
          <div className="spacer" />
          <input placeholder="Cari aset" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="asset-grid">
          {shown.map((a) => (
            <button key={a.id} aria-pressed={a.id === draft?.id} onClick={() => setDraft(fromAsset(a))}>
              <img src={convertFileSrc(a.poster)} alt="" />
              <span>{a.name}</span>
              <span className="muted">{TEMPLATES[a.template]?.kind} · {short(a.duration)} · {a.params.ratio}</span>
            </button>
          ))}
        </div>
        {!shown.length && <p className="muted">{assets.length ? "Tidak ada aset yang cocok." : "Library masih kosong."}</p>}
        <h3>Buat aset baru dari template</h3>
        <div className="actions">
          {(Object.keys(TEMPLATES) as TemplateId[]).map((id) => (
            <button key={id} disabled={progress !== null} onClick={() => start(id)}>{TEMPLATES[id].label}</button>
          ))}
        </div>
      </section>
      <aside className="inspector">
        {!draft ? (
          <p className="muted">Pilih aset atau template.</p>
        ) : (
          <>
            <h2>Edit template: {draft.name}</h2>
            <div className="player">
              <Player key={`${draft.template}-${draft.params.ratio}`} component={template!.component as React.FC<AssetProps>}
                inputProps={draft.params} fps={FPS} compositionWidth={size!.width} compositionHeight={size!.height}
                durationInFrames={Math.max(15, Math.round(draft.params.duration * FPS))}
                autoPlay loop style={{ width: draft.params.ratio === "9:16" ? 118 : "100%", aspectRatio: `${size!.width} / ${size!.height}` }} />
            </div>
            <fieldset disabled={progress !== null}>
              <label className="field">
                Nama
                <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  onBlur={() => rename().catch(fail)} />
              </label>
              {template!.fields.map((field) => (
                <label key={field} className="field">
                  {field === "text" ? "Teks" : "Teks kedua"}
                  <input value={draft.params[field]} onChange={(e) => set({ [field]: e.target.value })} />
                </label>
              ))}
              <label className="color">
                Warna
                <input type="color" value={draft.params.color} onChange={(e) => set({ color: e.target.value })} />
              </label>
              <label className="field">
                Durasi (detik)
                <input type="number" min={1} max={60} step={0.5} value={draft.params.duration}
                  onChange={(e) => e.target.value && set({ duration: Math.max(0.5, Math.min(60, +e.target.value)) })} />
              </label>
              <label className="field">
                Rasio
                <select value={draft.params.ratio} onChange={(e) => set({ ratio: e.target.value as AssetProps["ratio"] })}>
                  <option>9:16</option>
                  <option>16:9</option>
                </select>
              </label>
              {saved && <button onClick={() => remove().catch(fail)}>Hapus aset</button>}
            </fieldset>
            <div className="spacer" />
            <div className="foot">
            {progress !== null && (
              <>
                <span>Merender…<progress max={1} value={progress} /></span>
                <button onClick={() => void api.cancelTranscribe()}>Batalkan</button>
              </>
            )}
            <button disabled={progress !== null || !dirty} onClick={() => void render()}>Render &amp; simpan</button>
            <button className="primary" disabled={progress !== null} onClick={() => use().catch(fail)}>Pakai di timeline</button>
            </div>
          </>
        )}
      </aside>
    </>
  );
}
