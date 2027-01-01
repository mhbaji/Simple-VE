import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { api } from "./api";
import { Editor } from "./screens/Editor";
import { ProjectList } from "./screens/ProjectList";
import { useStore } from "./state/store";
import type { Session } from "./types";
import "./App.css";

function App() {
  const settings = useStore((s) => s.settings);
  const isOpen = useStore((s) => !!s.open);
  const error = useStore((s) => s.error);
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
      if (!useStore.getState().open) return;
      event.preventDefault();
      const closed = await useStore.getState().closeProject().catch(() => false);
      if (closed || window.confirm("Perubahan terakhir gagal disimpan. Tetap tutup?")) {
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
    </>
  );
}

export default App;
