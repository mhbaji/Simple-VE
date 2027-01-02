import { ask } from "../state/confirm";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { api } from "../api";
import { captionSrt } from "../captionFile";
import { useAutoCaption } from "../state/autoCaption";
import { short } from "../format";
import { parseSrt } from "../srt";
import { captionClips } from "../state/captions";
import { useStore } from "../state/store";
import { FONTS } from "../textImage";
import type { CaptionStyle } from "../types";

const uid = () => crypto.randomUUID();
const SRT = [{ name: "Subtitle SRT", extensions: ["srt"] }];
const POSITIONS = [["Bawah", 0.3], ["Tengah", 0], ["Atas", -0.3]] as const;

export function CaptionPanel() {
  const project = useStore((s) => s.open)!;
  const selected = useStore((s) => s.selected);
  const { dispatch, endGroup, seek, fail } = useStore.getState();
  const { doc } = project.history;
  const clips = captionClips(doc);
  const locked = doc.tracks.some((t) => t.locked && t.clips.some((c) => c.caption !== undefined));
  const current = clips.find((c) => selected.includes(c.id));

  const auto = useAutoCaption((s) => s.progress);

  const pick = (id: string, start: number) => {
    useStore.setState({ selected: [id], playing: false });
    seek(start);
  };

  const importSrt = async () => {
    const path = await openDialog({ filters: SRT });
    if (!path) return;
    const cues = parseSrt(await api.readSrt(path));
    if (!cues.length) return fail("Tidak ada baris caption di file itu.");
    if (clips.length && !(await ask(`Ganti ${clips.length} baris caption yang ada?`))) return;
    dispatch({ type: "addCaptions", items: cues.map((c) => ({ ...c, id: uid() })), replace: true });
  };

  const exportSrt = async () => {
    const path = await saveDialog({ filters: SRT, defaultPath: `${project.name}.srt` });
    if (path) await api.writeSrt(path, captionSrt(doc));
  };

  const add = () => {
    const { time } = useStore.getState();
    const id = uid();
    dispatch({ type: "addCaptions", items: [{ id, start: time, end: time + 2, text: "Teks caption" }], replace: false });
    useStore.setState({ selected: [id], playing: false });
  };

  const split = () => {
    const { time } = useStore.getState();
    const { id, start, duration } = current!;
    const inside = time > start + 0.1 && time < start + duration - 0.1;
    dispatch({ type: "split", time: inside ? time : start + duration / 2, targets: [{ clipId: id, newId: uid() }] });
  };

  return (
    <aside className="captions">
      <h2>Caption</h2>
      <div className="pair">
        <button disabled={locked} onClick={() => importSrt().catch(fail)}>Impor SRT</button>
        <button disabled={!captionSrt(doc)} onClick={() => exportSrt().catch(fail)}>Ekspor SRT</button>
        <button className="primary" disabled={locked || auto !== null}
          onClick={() => useAutoCaption.getState().start().catch(fail)}>Auto caption</button>
      </div>
      {auto === null ? (
        <p className="muted">Bahasa: Indonesia · speech to text berjalan di PC</p>
      ) : (
        <div className="pair">
          <span>Mendengarkan… {Math.round(auto * 100)}%<progress max={1} value={auto} /></span>
          <button onClick={() => void useAutoCaption.getState().cancel()}>Batalkan</button>
        </div>
      )}
      <fieldset disabled={locked}>
        <ol>
          {clips.map((c) => {
            const active = c.id === current?.id;
            const end = c.start + c.duration;
            const time = (start: number, finish: number) =>
              dispatch({ type: "setCaptionTime", clipId: c.id, start, end: finish });
            return (
              <li key={c.id} className={active ? "active" : ""} onClick={() => !active && pick(c.id, c.start)}>
                <span>{short(c.start)}–{short(end)}</span>
                <textarea aria-label="Teks caption" rows={1} value={c.caption}
                  onFocus={() => !active && pick(c.id, c.start)}
                  onChange={(e) => dispatch({ type: "updateClips", clipIds: [c.id], patch: { caption: e.target.value } }, `caption:${c.id}`)}
                  onBlur={endGroup} />
                {active && (
                  <div className="times">
                    <label>
                      Mulai (dtk)
                      <input type="number" min={0} step={0.1} value={+c.start.toFixed(2)}
                        onChange={(e) => e.target.value && time(+e.target.value, end)} />
                    </label>
                    <label>
                      Selesai (dtk)
                      <input type="number" min={0} step={0.1} value={+end.toFixed(2)}
                        onChange={(e) => +e.target.value > c.start && time(c.start, +e.target.value)} />
                    </label>
                    <button onClick={() => dispatch({ type: "remove", clipIds: [c.id] })}>Hapus</button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        {!clips.length && <p className="muted">Belum ada caption. Impor file SRT atau tambah baris.</p>}
        <div className="pair">
          <button onClick={add}>Tambah baris</button>
          <button disabled={!current || current === clips.at(-1)}
            onClick={() => dispatch({ type: "mergeCaption", clipId: current!.id })}>Gabungkan</button>
          <button disabled={!current} onClick={split}>Pisahkan</button>
        </div>
      </fieldset>
    </aside>
  );
}

export function CaptionStylePanel() {
  const style = useStore((s) => s.open)!.history.doc.captionStyle;
  const { dispatch, endGroup } = useStore.getState();
  const set = (patch: Partial<CaptionStyle>, key?: string) => dispatch({ type: "setCaptionStyle", patch }, key);

  const check = (label: string, key: "bold" | "background" | "burnIn" | "highlight") => (
    <label className="check">
      <input type="checkbox" checked={style[key]} onChange={(e) => set({ [key]: e.target.checked })} />
      {label}
    </label>
  );
  const color = (label: string, key: "color" | "backgroundColor" | "highlightColor") => (
    <label className="color">
      {label}
      <input type="color" value={style[key]} onChange={(e) => set({ [key]: e.target.value }, key)} onBlur={endGroup} />
    </label>
  );
  const slider = (label: string, value: number, min: number, max: number, text: string, apply: (v: number) => void) => (
    <label className="slider">
      <span><span>{label}</span><span>{text}</span></span>
      <input type="range" aria-label={label} min={min} max={max} value={value}
        onChange={(e) => apply(+e.target.value)} onPointerUp={endGroup} onBlur={endGroup} />
    </label>
  );

  return (
    <aside className="inspector">
      <h2>Gaya caption</h2>
      <label className="field">
        Font
        <select value={style.font} onChange={(e) => set({ font: e.target.value })}>
          {FONTS.map((f) => <option key={f}>{f}</option>)}
        </select>
      </label>
      {slider("Ukuran", style.size, 12, 80, String(style.size), (size) => set({ size }, "size"))}
      {color("Warna", "color")}
      {check("Tebal", "bold")}
      <label className="field">
        Posisi
        <select value={POSITIONS.find(([, y]) => y === style.y)?.[0] ?? "Bebas"}
          onChange={(e) => set({ y: POSITIONS.find(([name]) => name === e.target.value)?.[1] ?? style.y })}>
          {POSITIONS.map(([name]) => <option key={name}>{name}</option>)}
          <option disabled>Bebas</option>
        </select>
      </label>
      {slider("Geser tegak", Math.round(style.y * 100), -45, 45, `${Math.round(style.y * 100)}%`,
        (v) => set({ y: v / 100 }, "y"))}
      {check("Sorot kata yang diucapkan", "highlight")}
      {style.highlight && color("Warna sorot", "highlightColor")}
      {style.highlight && <p className="muted">Sorot hanya untuk baris hasil auto caption.</p>}
      {check("Latar belakang", "background")}
      {style.background && color("Warna latar", "backgroundColor")}
      {check("Tempel ke video (burn-in)", "burnIn")}
    </aside>
  );
}
