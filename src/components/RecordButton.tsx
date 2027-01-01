import { useEffect, useState } from "react";
import { timecode } from "../format";
import { useStore } from "../state/store";
import { useVoice } from "../state/voice";
import { Icon } from "./Icon";

export function RecordButton() {
  const recording = useVoice((s) => s.recording);
  const locked = useStore((s) => s.open!.history.doc.tracks.find((t) => t.kind === "voiceover")!.locked);
  const { record, stopRecording } = useVoice.getState();
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setTick((t) => t + 1), 250);
    return () => window.clearInterval(timer);
  }, [recording]);
  // Pindah halaman atau menutup project tidak boleh membuang rekaman.
  useEffect(() => () => useVoice.getState().stopRecording(), []);

  return recording ? (
    <button className="record on" onClick={stopRecording}>
      <span className="dot" /> Stop {timecode((Date.now() - recording.since) / 1000)}
    </button>
  ) : (
    <button className="record" disabled={locked} title="Rekam ke track voice over di posisi playhead"
      onClick={() => record().catch((e) => useStore.getState().fail(`Mikrofon tidak bisa dipakai: ${e}`))}>
      <Icon name="voice" size={16} /> Rekam
    </button>
  );
}

/** Baris sementara yang menunjukkan panjang rekaman. */
export function RecordingRow({ zoom, width }: { zoom: number; width: number }) {
  const recording = useVoice((s) => s.recording);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setTick((t) => t + 1), 100);
    return () => window.clearInterval(timer);
  }, [recording]);
  if (!recording) return null;

  const seconds = (Date.now() - recording.since) / 1000;
  return (
    <div className="row recording">
      <div className="track-label"><span>Rekaman</span></div>
      <div className="lane" style={{ width }}>
        <div className="take" style={{ left: recording.at * zoom, width: Math.max(2, seconds * zoom) }} />
        <span style={{ left: (recording.at + seconds) * zoom + 8 }}>{timecode(seconds)}</span>
      </div>
    </div>
  );
}
