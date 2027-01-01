import { useEffect, useState } from "react";
import { api } from "../api";
import { CLIENTS } from "../mcpClients";
import { useStore } from "../state/store";

export function AssistantSettings() {
  const settings = useStore((s) => s.settings)!;
  const { updateSettings, fail } = useStore.getState();
  const [bridge, setBridge] = useState("");
  const [shown, setShown] = useState<{ label: string; text: string; copied: boolean } | null>(null);

  useEffect(() => {
    api.mcpBridgePath().then(setBridge).catch(fail);
  }, []);

  const copy = async (label: string, text: string) => {
    const copied = await navigator.clipboard.writeText(text).then(() => true, () => false);
    setShown({ label, text, copied });
  };

  return (
    <section>
      <h2>Asisten AI (MCP)</h2>
      <label className="check">
        <input type="checkbox" checked={settings.mcpEnabled}
          onChange={(e) => updateSettings({ mcpEnabled: e.target.checked })} />
        Izinkan koneksi dari PC ini
      </label>
      <span className="muted">Teks seperti transkrip dan nama file yang dibaca asisten terkirim ke penyedianya.</span>
      <div className="clients">
        {CLIENTS.map(({ label, config }) => (
          <button key={label} disabled={!bridge} onClick={() => void copy(label, config(bridge))}>
            Salin {label}
          </button>
        ))}
      </div>
      {shown && (
        <>
          <span className="muted">
            {shown.copied ? `Konfigurasi ${shown.label} sudah disalin.` : `Salin konfigurasi ${shown.label} di bawah ini.`}
          </span>
          <textarea aria-label="Konfigurasi" readOnly rows={shown.text.split("\n").length + 1} value={shown.text} />
        </>
      )}
      <span className="muted">Hapus dan timpa file selalu minta konfirmasi di aplikasi.</span>
    </section>
  );
}
