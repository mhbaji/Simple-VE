import { useState } from "react";
import { Icon } from "../components/Icon";
import type { IconName } from "../components/Icon";
import { MediaPanel } from "../components/MediaPanel";
import { Preview } from "../components/Preview";
import { Timeline } from "../components/Timeline";
import { timecode } from "../format";
import { useStore } from "../state/store";
import { SettingsScreen } from "./Settings";

const LATER: [IconName, string, number][] = [
  ["text", "Teks", 3],
  ["caption", "Caption", 4],
  ["voice", "Suara", 6],
  ["audio", "Audio", 8],
  ["asset", "Aset", 7],
];

const SAVE_TEXT = { tersimpan: "tersimpan otomatis", menyimpan: "menyimpan…", gagal: "gagal menyimpan" };

function ClipInfo() {
  const doc = useStore((s) => s.open)!.history.doc;
  const selected = useStore((s) => s.selected);
  const clip = doc.tracks.flatMap((t) => t.clips).find((c) => c.id === selected);
  const media = clip && doc.media.find((m) => m.id === clip.mediaId);
  if (!clip || !media) {
    return <aside className="inspector"><p className="muted">Pilih klip di timeline.</p></aside>;
  }
  return (
    <aside className="inspector">
      <h2>Klip: {media.name}</h2>
      <dl>
        <dt>Mulai</dt><dd>{timecode(clip.start)}</dd>
        <dt>Durasi</dt><dd>{timecode(clip.duration)}</dd>
        <dt>Ukuran</dt><dd>{media.width} × {media.height}</dd>
        <dt>FPS</dt><dd>{media.fps ? media.fps.toFixed(2) : "-"}</dd>
        <dt>Audio</dt><dd>{media.hasAudio ? "ada" : "tidak ada"}</dd>
      </dl>
    </aside>
  );
}

export function Editor() {
  const project = useStore((s) => s.open)!;
  const save = useStore((s) => s.save);
  const { undo, redo, closeProject } = useStore.getState();
  const [page, setPage] = useState<"media" | "settings">("media");
  const { past, future } = project.history;

  return (
    <div className="editor">
      <header>
        <button className="icon" aria-label="Daftar project" title="Daftar project" onClick={() => closeProject()}>
          <Icon name="back" />
        </button>
        <strong>Simple VE</strong>
        <span className={save === "gagal" ? "warn" : "muted"}>{project.name} · {SAVE_TEXT[save]}</span>
        <div className="spacer" />
        <button className="icon" aria-label="Undo" title="Undo" disabled={!past.length} onClick={undo}>
          <Icon name="undo" />
        </button>
        <button className="icon" aria-label="Redo" title="Redo" disabled={!future.length} onClick={redo}>
          <Icon name="redo" />
        </button>
        <button className="primary" disabled title="Tersedia di tahap 2">Ekspor</button>
      </header>
      <div className="editor-body">
        <nav aria-label="Menu utama">
          <button aria-current={page === "media"} onClick={() => setPage("media")}>
            <Icon name="media" size={20} /><span>Media</span>
          </button>
          {LATER.map(([icon, label, stage]) => (
            <button key={icon} disabled title={`Tersedia di tahap ${stage}`}>
              <Icon name={icon} size={20} /><span>{label}</span>
            </button>
          ))}
          <button aria-current={page === "settings"}
            onClick={() => { useStore.setState({ playing: false }); setPage("settings"); }}>
            <Icon name="settings" size={20} /><span>Atur</span>
          </button>
        </nav>
        {page === "settings" ? (
          <SettingsScreen />
        ) : (
          <>
            <MediaPanel />
            <Preview />
            <ClipInfo />
          </>
        )}
      </div>
      {page === "media" && <Timeline />}
    </div>
  );
}
