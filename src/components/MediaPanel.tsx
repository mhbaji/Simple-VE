import { convertFileSrc } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { short } from "../format";
import { cacheKey, useStore } from "../state/store";
import { pickRelink } from "../relink";
import { videoTrack } from "../state/commands";
import { Icon } from "./Icon";

export function MediaPanel() {
  const project = useStore((s) => s.open)!;
  const busy = useStore((s) => s.busy);
  const { importFiles, dispatch, fail } = useStore.getState();
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);

  const pick = async () => {
    const paths = await openDialog({
      multiple: true,
      filters: [{ name: "Video", extensions: ["mp4", "mov", "webm"] }],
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
      {!doc.media.length && <p className="muted">Belum ada media. Impor video MP4, MOV, atau WebM.</p>}
      <div className="media-grid">
        {shown.map((m) => {
          const thumb = project.cache[cacheKey(m)]?.thumb;
          const missing = project.missing.includes(m.path);
          return (
            <div key={m.id} className="media-card" title={m.path}>
              <div className="thumb">
                {thumb && <img src={convertFileSrc(thumb)} alt="" />}
                <button className="add" aria-label={`Tambahkan ${m.name} ke timeline`}
                  title="Tambahkan ke timeline" disabled={locked || missing}
                  onClick={() => dispatch({ type: "addClip", clipId: crypto.randomUUID(), mediaId: m.id })}>
                  <Icon name="plus" size={14} />
                </button>
                <span className="badge">{short(m.duration)}</span>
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
