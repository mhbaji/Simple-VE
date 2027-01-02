import { useAutoCaption } from "../state/autoCaption";
import { useStore } from "../state/store";
import { Icon } from "./Icon";

/** Pintasan auto caption di halaman edit. */
export function AutoCaptionButton() {
  const on = useStore((s) => s.open!.autoCaption);
  const progress = useAutoCaption((s) => s.progress);

  return (
    <button className="auto-caption" aria-pressed={on}
      title={on
        ? "Auto caption menyala: audio baru otomatis dibuatkan caption. Klik untuk mematikan; caption yang ada tetap."
        : "Auto caption mati. Klik untuk membuat caption dari audio yang aktif."}
      onClick={() => {
        // Mematikan selagi mendengarkan juga menghentikan prosesnya.
        if (on && progress !== null) void useAutoCaption.getState().cancel();
        useStore.getState().toggleAutoCaption();
      }}>
      <Icon name="caption" size={16} />
      {progress !== null ? `Mendengarkan ${Math.round(progress * 100)}%` : `Auto caption ${on ? "nyala" : "mati"}`}
    </button>
  );
}
