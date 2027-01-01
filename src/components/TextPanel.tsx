import { useStore } from "../state/store";
import { TEXT_PRESETS } from "../textImage";

export function TextPanel() {
  const { addText } = useStore.getState();
  return (
    <aside className="media-panel">
      <h2>Tambah teks</h2>
      {TEXT_PRESETS.map((preset) => (
        <button key={preset.label} className="preset" onClick={() => addText(preset.style, preset.y)}
          style={{ fontSize: Math.max(13, preset.style.size * 0.4), fontWeight: preset.style.bold ? 800 : 400 }}>
          {preset.label}
        </button>
      ))}
      <p className="muted">Teks muncul di posisi playhead. Geser di preview untuk memindahkan, klik ganda untuk mengetik.</p>
    </aside>
  );
}
