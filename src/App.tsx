import { ask } from "./state/confirm";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { api } from "./api";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { ExportDialog } from "./components/ExportDialog";
import { Editor } from "./screens/Editor";
import { ProjectList } from "./screens/ProjectList";
import { useExport } from "./state/export";
import { useStore } from "./state/store";
import { listenAssistant } from "./state/mcp";
import type { Session } from "./types";
import "./App.css";

function App() {
  const settings = useStore((s) => s.settings);
  const isOpen = useStore((s) => !!s.open);
  const error = useStore((s) => s.error);
  const mcpEnabled = useStore((s) => s.settings?.mcpEnabled);

  useEffect(() => {
    if (mcpEnabled === undefined) return;
    // Dengarkan dulu, baru buka koneksinya.
    listenAssistant()
      .then(() => api.mcpSet(mcpEnabled))
      .catch(useStore.getState().fail);
  }, [mcpEnabled]);
  const [crashed, setCrashed] = useState<Session | null>(null);

  // Begitu ada project dibuka, tawaran pemulihan lama tidak berlaku lagi.
  useEffect(() => {
    if (isOpen) setCrashed(null);
  }, [isOpen]);

  useEffect(() => {
    const { init, fail } = useStore.getState();
    // Baca penanda sesi lebih dulu, sebelum ada project yang dibuka.
    api.getSession().then(setCrashed).then(init).catch(fail);

    const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
      const rendering = useExport.getState().job?.status === "running";
      if (!useStore.getState().open && !rendering) return;
      event.preventDefault();
      if (rendering) {
        if (!(await ask("Render masih berjalan. Batalkan dan tutup?"))) return;
        await useExport.getState().cancel();
        // beri waktu FFmpeg berhenti dan file sementara dihapus
        for (let i = 0; i < 50 && useExport.getState().job?.status === "running"; i++) {
          await new Promise((r) => setTimeout(r, 100));
        }
      }
      const closed = await useStore.getState().closeProject().catch(() => false);
      if (closed || (await ask("Perubahan terakhir gagal disimpan. Tetap tutup?"))) {
        await getCurrentWindow().destroy();
      }
    });
    return () => void unlisten.then((stop) => stop());
  }, []);

  return (
    <>
      {error && (
        <div className="error" role="alert">
          <span>{error}</span>
          <button onClick={() => useStore.setState({ error: null })}>Tutup</button>
        </div>
      )}
      {!settings ? null : isOpen ? (
        <Editor />
      ) : (
        <ProjectList crashed={crashed} dismissCrash={() => setCrashed(null)} />
      )}
      <ExportDialog />
      <ConfirmDialog />
    </>
  );
}

export default App;
