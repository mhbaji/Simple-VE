import { convertFileSrc } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { short } from "../format";
import { cacheKey, useStore } from "../state/store";
import { EXTENSIONS, pickRelink } from "../relink";
import { videoTrack } from "../state/commands";
import { Icon } from "./Icon";

export function MediaPanel() {
  const project = useStore((s) => s.open)!;
  const busy = useStore((s) => s.busy);
  const { importFiles, dispatch, addLayer, fail } = useStore.getState();
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);

  const pick = async () => {
    const paths = await openDialog({
      multiple: true,
      filters: [
        { name: "Video, gambar, audio", extensions: Object.values(EXTENSIONS).flat() },
      ],
    });
    if (!paths?.length) return;
    setLoading(true);
    await importFiles(paths).catch(fail);
    setLoading(false);
  };

  const { doc } = project.history;
  const locked = videoTrack(doc).locked;
  const shown = doc.media.filter((m) => m.name.toLowerCase().includes(query.toLowerCase()));

  return (
    <aside className="media-panel">
      <button className="primary" onClick={pick} disabled={loading}>
        {loading ? "Mengimpor…" : "Impor file"}
      </button>
      <input aria-label="Cari media" placeholder="Cari media" value={query}
        onChange={(e) => setQuery(e.target.value)} />
      {!doc.media.length && <p className="muted">Belum ada media. Impor video, gambar, atau audio.</p>}
      <div className="media-grid">
        {shown.map((m) => {
          const thumb = project.cache[cacheKey(m)]?.thumb;
          const missing = project.missing.includes(m.path);
          return (
            <div key={m.id} className="media-card" title={m.path}>
              <div className="thumb">
                {thumb && <img src={convertFileSrc(thumb)} alt="" />}
                {m.kind === "audio" && <span className="kind"><Icon name="audio" size={28} /></span>}
                <div className="add">
                  {m.kind === "video" && (
                    <>
                      <button aria-label={`Tambahkan ${m.name} ke timeline`} title="Tambahkan ke baris gambar utama"
                        disabled={locked || missing}
                        onClick={() => dispatch({ type: "addClip", clipId: crypto.randomUUID(), mediaId: m.id })}>
                        <Icon name="plus" size={14} />
                      </button>
                      <button aria-label={`Tambahkan ${m.name} sebagai overlay`} title="Tambahkan sebagai B-roll di playhead"
                        disabled={missing} onClick={() => addLayer(m.id)}>
                        <Icon name="asset" size={14} />
                      </button>
                    </>
                  )}
                  {m.kind !== "video" && (
                    <button aria-label={`Tambahkan ${m.name} sebagai ${m.kind === "image" ? "overlay" : "musik"}`}
                      title={m.kind === "image" ? "Tambahkan sebagai overlay di playhead" : "Tambahkan sebagai musik di playhead"}
                      disabled={missing} onClick={() => addLayer(m.id)}>
                      <Icon name="plus" size={14} />
                    </button>
                  )}
                </div>
                <span className="badge">{m.kind === "image" ? "foto" : short(m.duration)}</span>
              </div>
              <span className="media-name">{m.name}</span>
              {missing && (
                <>
                  <span className="warn">File tidak ditemukan</span>
                  <button onClick={() => pickRelink(m)}>Cari file</button>
                </>
              )}
              {busy.includes(m.id) && <span className="muted">Membuat proxy…</span>}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
