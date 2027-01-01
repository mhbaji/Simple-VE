import { useState } from "react";
import { api } from "../api";
import { useStore } from "../state/store";
import type { Clip, Media } from "../types";

/** Bersihkan noise dan ratakan volume; asli dan hasil bisa ditukar untuk dibandingkan. */
export function CleanButtons({ clip, media }: { clip: Clip; media: Media }) {
  const doc = useStore((s) => s.open)!.history.doc;
  const [busy, setBusy] = useState(false);
  const original = doc.media.find((m) => m.id === clip.originalId);
  // Versi bersih yang sudah pernah dibuat untuk media ini.
  const [made, setMade] = useState<Record<string, string>>({});
  const cleaned = doc.media.find((m) => m.id === made[media.id]);

  const clean = async () => {
    const { settings, open, addFile, dispatch, fail } = useStore.getState();
    setBusy(true);
    try {
      const path = await api.cleanAudio(settings!.libraryDir, media.path);
      if (useStore.getState().open?.dir !== open!.dir) return;
      const next = await addFile(path);
      if (!next) return;
      setMade((m) => ({ ...m, [media.id]: next.id }));
      dispatch({ type: "swapMedia", clipId: clip.id, mediaId: next.id, originalId: media.id });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const { dispatch } = useStore.getState();
  if (original) {
    return (
      <button title="Bandingkan dengan suara sebelum dibersihkan"
        onClick={() => {
          setMade((m) => ({ ...m, [original.id]: media.id }));
          dispatch({ type: "swapMedia", clipId: clip.id, mediaId: original.id });
        }}>
        Dengar suara asli
      </button>
    );
  }
  return cleaned ? (
    <button onClick={() => dispatch({ type: "swapMedia", clipId: clip.id, mediaId: cleaned.id, originalId: media.id })}>
      Pakai suara bersih
    </button>
  ) : (
    <button disabled={busy} onClick={() => void clean()}>
      {busy ? "Membersihkan…" : "Bersihkan noise & ratakan volume"}
    </button>
  );
}
