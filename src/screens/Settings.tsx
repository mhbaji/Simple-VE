import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { AssistantSettings } from "../components/AssistantSettings";
import { SHORTCUTS } from "../shortcuts";
import { useStore } from "../state/store";
import type { Ratio, Settings } from "../types";

const FOLDERS = [
  ["projectsDir", "Project"],
  ["libraryDir", "Library aset"],
  ["modelsDir", "Model AI"],
  ["outputDir", "Hasil ekspor"],
] as const;

export function SettingsScreen() {
  const settings = useStore((s) => s.settings)!;
  const { updateSettings } = useStore.getState();

  const pick = async (key: keyof Settings & `${string}Dir`) => {
    const dir = await openDialog({ directory: true, defaultPath: settings[key] });
    if (dir) await updateSettings({ [key]: dir });
  };

  return (
    <div className="settings">
      <section>
        <h2>Folder</h2>
        {FOLDERS.map(([key, label]) => (
          <div className="folder" key={key}>
            <label>
              {label}
              <input readOnly value={settings[key]} title={settings[key]} />
            </label>
            <button onClick={() => pick(key)}>Pilih</button>
          </div>
        ))}
        <span className="muted">Project lama tetap di folder sebelumnya; buka lewat "Buka project".</span>
      </section>
      <section>
        <h2>Performa</h2>
        <label className="check">
          <input type="checkbox" checked={settings.useProxy}
            onChange={(e) => updateSettings({ useProxy: e.target.checked })} />
          Buat file proxy agar preview lancar
        </label>
        <span className="muted">Video yang tidak bisa diputar langsung selalu dibuatkan proxy.</span>
      </section>
      <AssistantSettings />
      <section>
        <h2>Umum</h2>
        <label>
          Rasio project baru
          <select value={settings.defaultRatio}
            onChange={(e) => updateSettings({ defaultRatio: e.target.value as Ratio })}>
            <option>9:16</option>
            <option>16:9</option>
          </select>
        </label>
        <label>
          Jumlah kotak grid
          <select value={settings.gridSize} onChange={(e) => updateSettings({ gridSize: +e.target.value })}>
            {[3, 8, 16].map((n) => (
              <option key={n} value={n}>{n} × {n}</option>
            ))}
          </select>
        </label>
        <span className="muted">Project selalu tersimpan otomatis.</span>
      </section>
      <section>
        <h2>Shortcut keyboard</h2>
        {SHORTCUTS.map(([action, keys]) => (
          <div className="shortcut" key={action}>
            <span>{action}</span>
            <kbd>{keys}</kbd>
          </div>
        ))}
      </section>
    </div>
  );
}
