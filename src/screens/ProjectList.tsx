import { convertFileSrc } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { api } from "../api";
import { Icon } from "../components/Icon";
import { relativeDay, short } from "../format";
import { useStore } from "../state/store";
import type { ProjectSummary, Ratio, Session } from "../types";
import { SettingsScreen } from "./Settings";

interface Props {
  /** Project yang masih terbuka saat aplikasi terakhir tertutup mendadak. */
  crashed: Session | null;
  dismissCrash: () => void;
}

export function ProjectList({ crashed, dismissCrash }: Props) {
  const settings = useStore((s) => s.settings)!;
  const { openProject, createProject, fail } = useStore.getState();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [page, setPage] = useState<"list" | "settings">("list");
  const [draft, setDraft] = useState<{ name: string; ratio: Ratio } | null>(null);

  useEffect(() => {
    if (page === "list") api.listProjects().then(setProjects).catch(fail);
  }, [page, settings.projectsDir]);

  const browse = async () => {
    const file = await openDialog({
      defaultPath: settings.projectsDir,
      filters: [{ name: "Project Simple VE", extensions: ["json"] }],
    });
    if (file) await openProject(file.replace(/[\\/][^\\/]+$/, "")).catch(fail);
  };

  const recover = async () => {
    try {
      await openProject(crashed!.dir);
      dismissCrash();
    } catch (e) {
      fail(e);
    }
  };

  if (page === "settings") {
    return (
      <div className="projects">
        <div className="projects-head">
          <button className="icon" aria-label="Kembali" onClick={() => setPage("list")}>
            <Icon name="back" />
          </button>
          <h1>Pengaturan</h1>
        </div>
        <SettingsScreen />
      </div>
    );
  }

  return (
    <div className="projects">
      <div className="projects-head">
        <h1>Simple VE</h1>
        <div className="spacer" />
        <button onClick={() => setPage("settings")}>Pengaturan</button>
        <button onClick={browse}>Buka project</button>
        <button className="primary" onClick={() => setDraft({ name: "", ratio: settings.defaultRatio })}>
          Project baru
        </button>
      </div>

      {draft && (
        <form className="banner" onSubmit={(e) => {
          e.preventDefault();
          createProject(draft.name.trim() || "Tanpa nama", draft.ratio).catch(fail);
        }}>
          <input autoFocus aria-label="Nama project" placeholder="Nama project" value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <select aria-label="Rasio" value={draft.ratio}
            onChange={(e) => setDraft({ ...draft, ratio: e.target.value as Ratio })}>
            <option>9:16</option>
            <option>16:9</option>
          </select>
          <button className="primary" type="submit">Buat</button>
          <button type="button" onClick={() => setDraft(null)}>Batal</button>
        </form>
      )}

      {crashed && (
        <div className="banner accent">
          <span>Aplikasi tertutup mendadak. Pulihkan kerjaan terakhir "{crashed.name}"?</span>
          <button className="primary" onClick={recover}>Pulihkan</button>
          <button onClick={() => api.setSession(null).then(dismissCrash).catch(fail)}>Abaikan</button>
        </div>
      )}

      <h2>Project terakhir</h2>
      {projects?.length === 0 && <p className="muted">Belum ada project.</p>}
      <div className="cards">
        {projects?.map((p) => (
          <button key={p.dir} className="card" title={p.dir} onClick={() => openProject(p.dir).catch(fail)}>
            <div className="thumb">{p.thumb && <img src={convertFileSrc(p.thumb)} alt="" />}</div>
            <span>{p.name}</span>
            <span className="muted">{p.ratio} · {short(p.duration)} · {relativeDay(p.updatedAt)}</span>
            {p.missing > 0 && <span className="warn">{p.missing} file video tidak ditemukan</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
