import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ThumbnailScreen } from "./Thumbnail";
import { Icon } from "../components/Icon";
import { CaptionPanel, CaptionStylePanel } from "../components/CaptionPanel";
import { VoicePanel, VoiceSidePanel } from "../components/VoicePanel";
import { AudioPanel } from "../components/AudioPanel";
import { AssetPanel } from "../components/AssetPanel";
import { MediaPanel } from "../components/MediaPanel";
import { Preview } from "../components/Preview";
import { TextPanel } from "../components/TextPanel";
import { Timeline } from "../components/Timeline";
import { Inspector } from "../components/Inspector";
import { pickRelink } from "../relink";
import { useShortcuts } from "../shortcuts";
import { useAutoCaptionWatcher } from "../state/autoCaption";
import { usePreviewWindow } from "../previewWindow";
import { PreviewColumn } from "../components/PreviewColumn";
import { docDuration } from "../state/commands";
import { useExport } from "../state/export";
import { useStore } from "../state/store";
import { useAssistant } from "../state/mcp";
import { SettingsScreen } from "./Settings";

const SAVE_TEXT = { tersimpan: "tersimpan otomatis", menyimpan: "menyimpan…", gagal: "gagal menyimpan" };

export function Editor() {
  const project = useStore((s) => s.open)!;
  const save = useStore((s) => s.save);
  const { undo, redo, closeProject } = useStore.getState();
  const [page, setPage] = useState<"media" | "text" | "caption" | "voice" | "asset" | "audio" | "thumbnail" | "settings">("media");
  const { past, future, doc } = project.history;
  const job = useExport((s) => s.job);
  const missing = doc.media.filter((m) => project.missing.includes(m.path));
  const { popup, detach, attach } = usePreviewWindow();
  useShortcuts(popup?.window);
  useAutoCaptionWatcher();
  // Menyala setelah ada perintah dari asisten selama koneksi diizinkan.
  const assistant = useAssistant((s) => s.used) && !!useStore.getState().settings?.mcpEnabled;
  const thumbnailAsked = useExport((s) => s.thumbnailAsked);
  useEffect(() => {
    if (!thumbnailAsked) return;
    useExport.setState({ thumbnailAsked: false });
    setPage("thumbnail");
  }, [thumbnailAsked]);

  const hasPreview = page === "media" || page === "text" || page === "caption";
  const preview = (
    <Preview detached={!!popup} onDetach={popup ? attach : detach}
      onThumbnail={() => { useStore.setState({ playing: false }); setPage("thumbnail"); }} />
  );

  return (
    <div className="editor">
      <header>
        <button className="icon" aria-label="Daftar project" title="Daftar project" onClick={() => closeProject()}>
          <Icon name="back" />
        </button>
        <strong>Simple VE</strong>
        <span className={save === "gagal" ? "warn" : "muted"}>{project.name} · {SAVE_TEXT[save]}</span>
        <div className="spacer" />
        {assistant && <span className="assistant">Asisten AI tersambung</span>}
        <button className="icon" aria-label="Undo" title="Undo" disabled={!past.length} onClick={undo}>
          <Icon name="undo" />
        </button>
        <button className="icon" aria-label="Redo" title="Redo" disabled={!future.length} onClick={redo}>
          <Icon name="redo" />
        </button>
        <button className="primary" disabled={!job && !docDuration(doc)}
          onClick={() => { useStore.setState({ playing: false }); useExport.getState().show(); }}>
          {job?.status === "running" ? `Merender ${Math.floor(job.percent)}%` : "Ekspor"}
        </button>
      </header>
      {missing.length > 0 && (
        <div className="missing-bar">
          <span>{missing.length} file video tidak ditemukan: {missing[0].name}</span>
          <button onClick={() => pickRelink(missing[0])}>Hubungkan ulang</button>
        </div>
      )}
      <div className="editor-main">
      <div className="editor-left">
      <div className="editor-body">
        <nav aria-label="Menu utama">
          <button aria-current={page === "media"} onClick={() => setPage("media")}>
            <Icon name="media" size={20} /><span>Media</span>
          </button>
          <button aria-current={page === "text"} onClick={() => setPage("text")}>
            <Icon name="text" size={20} /><span>Teks</span>
          </button>
          <button aria-current={page === "caption"} onClick={() => setPage("caption")}>
            <Icon name="caption" size={20} /><span>Caption</span>
          </button>
          <button aria-current={page === "voice"} onClick={() => setPage("voice")}>
            <Icon name="voice" size={20} /><span>Suara</span>
          </button>
          <button aria-current={page === "asset"} onClick={() => { useStore.setState({ playing: false }); setPage("asset"); }}>
            <Icon name="asset" size={20} /><span>Aset</span>
          </button>
          <button aria-current={page === "audio"} onClick={() => setPage("audio")}>
            <Icon name="audio" size={20} /><span>Audio</span>
          </button>
          <button aria-current={page === "settings"}
            onClick={() => { useStore.setState({ playing: false }); setPage("settings"); }}>
            <Icon name="settings" size={20} /><span>Atur</span>
          </button>
        </nav>
        {page === "settings" ? (
          <SettingsScreen />
        ) : page === "thumbnail" ? (
          <ThumbnailScreen />
        ) : page === "audio" ? (
          <>
            <AudioPanel />
            <Inspector />
          </>
        ) : page === "asset" ? (
          <AssetPanel onUsed={() => setPage("media")} />
        ) : page === "voice" ? (
          <>
            <VoicePanel onRecord={() => setPage("media")} />
            <VoiceSidePanel />
          </>
        ) : (
          <>
            {page === "caption" ? <CaptionPanel /> : page === "text" ? <TextPanel /> : <MediaPanel />}
            {page === "caption" ? <CaptionStylePanel /> : <Inspector />}
          </>
        )}
      </div>
      {page !== "settings" && page !== "caption" && page !== "voice" && page !== "asset" && page !== "thumbnail" && <Timeline />}
      </div>
      {hasPreview && !popup && <PreviewColumn>{preview}</PreviewColumn>}
      </div>
      {popup && createPortal(preview, popup.root)}
    </div>
  );
}
