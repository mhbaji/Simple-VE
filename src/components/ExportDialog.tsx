import { convertFileSrc } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { api } from "../api";
import { duckEnvelope, speechIntervals } from "../ducking";
import { renderCaptions, renderText } from "../textImage";
import { captionSrt } from "../captionFile";
import { short } from "../format";
import { buildPlan, estimateBytes, QUALITY } from "../render";
import type { ExportOptions } from "../render";
import { docDuration, videoTrack } from "../state/commands";
import { useExport } from "../state/export";
import type { Job } from "../state/export";
import { useStore } from "../state/store";

const FPS = [24, 25, 30, 50, 60];

const size = (bytes: number) =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1).replace(".", ",")} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;

const slug = (name: string) =>
  name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "video";

function ExportForm() {
  const project = useStore((s) => s.open)!;
  const settings = useStore((s) => s.settings)!;
  const { dispatch, updateSettings, fail } = useStore.getState();
  const { hide, start } = useExport.getState();
  const { doc } = project.history;
  const video = videoTrack(doc);
  const first = doc.media.find((m) => m.id === video.clips[0]?.mediaId);
  const nearest = FPS.reduce((a, b) => (Math.abs(b - (first?.fps || 30)) < Math.abs(a - (first?.fps || 30)) ? b : a));

  const [name, setName] = useState(`${slug(project.name)}.mp4`);
  const [options, setOptions] = useState<Omit<ExportOptions, "output">>({
    resolution: 1080,
    fps: nearest,
    quality: "standar",
    encoder: "nvenc",
  });
  const [withSrt, setWithSrt] = useState(false);
  const captions = captionSrt(doc);
  const set = (patch: Partial<typeof options>) => setOptions({ ...options, ...patch });

  const duration = docDuration(doc);
  const used = new Set(doc.tracks.flatMap((t) => t.clips.map((c) => c.mediaId)));
  const missing = doc.media.filter((m) => used.has(m.id) && project.missing.includes(m.path));
  const badName = !name.trim() || /[\\/:*?"<>|]/.test(name);

  // Folder ekspor mungkin belum ada saat SRT ditulis lebih dulu; Rust membuatnya.
  const render = async () => {
    const file = /\.mp4$/i.test(name) ? name.trim() : `${name.trim()}.mp4`;
    const output = `${settings.outputDir}\\${file}`;
    if ((await api.fileExists(output)) && !window.confirm(`${file} sudah ada. Timpa?`)) return;
    if (withSrt && captions) {
      const srt = output.replace(/\.mp4$/i, ".srt");
      if ((await api.fileExists(srt)) && !window.confirm(`${file.replace(/\.mp4$/i, ".srt")} sudah ada. Timpa?`)) return;
      await api.writeSrt(srt, captions);
    }
    await useStore.getState().ensureLevels();
    const envelope = duckEnvelope(speechIntervals(doc, useStore.getState().levels));
    void start(buildPlan(doc, { ...options, output }, { envelope, text: renderText, captions: renderCaptions })).catch(fail);
  };

  return (
    <>
      <h1>Ekspor video</h1>
      <label>
        Nama file
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="folder">
        <label>
          Simpan di
          <input readOnly value={settings.outputDir} title={settings.outputDir} />
        </label>
        <button onClick={async () => {
          const dir = await openDialog({ directory: true, defaultPath: settings.outputDir });
          if (dir) await updateSettings({ outputDir: dir });
        }}>Pilih</button>
      </div>
      <div className="two">
        <label>
          Rasio
          <select value={doc.ratio} onChange={(e) => dispatch({ type: "setRatio", ratio: e.target.value as typeof doc.ratio })}>
            <option>9:16</option>
            <option>16:9</option>
          </select>
        </label>
        <label>
          Resolusi
          <select value={options.resolution} onChange={(e) => set({ resolution: +e.target.value as 720 | 1080 })}>
            <option value={1080}>1080p</option>
            <option value={720}>720p</option>
          </select>
        </label>
        <label>
          FPS
          <select value={options.fps} onChange={(e) => set({ fps: +e.target.value })}>
            {FPS.map((f) => <option key={f}>{f}</option>)}
          </select>
        </label>
        <label>
          Encoder
          <select value={options.encoder} onChange={(e) => set({ encoder: e.target.value as "nvenc" | "cpu" })}>
            <option value="nvenc">NVIDIA NVENC (GPU)</option>
            <option value="cpu">CPU</option>
          </select>
        </label>
      </div>
      <div className="three">
        {(Object.keys(QUALITY) as (keyof typeof QUALITY)[]).map((q) => (
          <button key={q} aria-pressed={options.quality === q} onClick={() => set({ quality: q })}>
            {QUALITY[q].label}
          </button>
        ))}
      </div>
      {captions && (
        <div>
          <label className="check">
            <input type="checkbox" checked={doc.captionStyle.burnIn}
              onChange={(e) => dispatch({ type: "setCaptionStyle", patch: { burnIn: e.target.checked } })} />
            Tempel caption ke video (burn-in)
          </label>
          <label className="check">
            <input type="checkbox" checked={withSrt} onChange={(e) => setWithSrt(e.target.checked)} />
            Simpan juga file SRT
          </label>
        </div>
      )}
      {missing.length > 0 && (
        <p className="warn">Hubungkan ulang dulu: {missing.map((m) => m.name).join(", ")}</p>
      )}
      <div className="actions">
        <span>
          Perkiraan ukuran: <b>± {size(estimateBytes(duration, QUALITY[options.quality].kbps[options.resolution]))}</b>
          {" · "}durasi {short(duration)}
        </span>
        <div className="spacer" />
        <button onClick={hide}>Batal</button>
        <button className="primary" disabled={!duration || missing.length > 0 || badName} onClick={() => render().catch(fail)}>
          Mulai render
        </button>
      </div>
    </>
  );
}

function Running({ job }: { job: Job }) {
  const { cancel, hide } = useExport.getState();
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((t) => t + 1), 500);
    return () => window.clearInterval(timer);
  }, []);

  const elapsed = (Date.now() - job.started) / 1000;
  const remaining = job.percent > 3 ? (elapsed * (100 - job.percent)) / job.percent : null;
  const speed = ((job.percent / 100) * job.plan.frames) / job.plan.fps / Math.max(elapsed, 0.1);
  const steps = ["Siapkan potongan", "Potong, sambung, dan encode video", "Campur audio dan tulis file"];

  return (
    <>
      <h1>Sedang merender…</h1>
      <div className="actions">
        <span>{job.plan.output.split("\\").at(-1)}</span>
        <div className="spacer" />
        <b>{Math.floor(job.percent)}%</b>
      </div>
      <progress max={100} value={job.percent} />
      {steps.map((step, i) => {
        const n = i + 1;
        const state = n < job.stage ? "selesai" : n === job.stage ? "berjalan" : "menunggu";
        return (
          <div key={step} className="actions">
            <span>{n}. {step}</span>
            <div className="spacer" />
            <span className={`step ${state}`}>{state}</span>
          </div>
        );
      })}
      <dl className="stats">
        <div><dt>Berjalan</dt><dd>{short(elapsed)}</dd></div>
        <div><dt>Sisa</dt><dd>{remaining === null ? "–" : short(remaining)}</dd></div>
        <div><dt>Kecepatan</dt><dd>{job.percent > 3 ? `${speed.toFixed(1).replace(".", ",")}x` : "–"}</dd></div>
        <div><dt>Encoder</dt><dd>{job.encoder}</dd></div>
      </dl>
      <div className="actions">
        <div className="spacer" />
        <button onClick={() => void cancel()}>Batalkan</button>
        <button onClick={hide}>Jalankan di latar</button>
      </div>
    </>
  );
}

function Finished({ job }: { job: Job }) {
  const { hide, reset } = useExport.getState();
  const { fail } = useStore.getState();
  const { plan } = job;
  const file = plan.output.split("\\").at(-1);
  const folder = plan.output.slice(0, plan.output.lastIndexOf("\\"));

  if (job.status === "error") {
    return (
      <>
        <h1>Render gagal</h1>
        <p className="warn">{job.error}</p>
        <div className="actions">
          <div className="spacer" />
          <button onClick={reset}>Coba lagi</button>
          <button className="primary" onClick={hide}>Kembali ke editor</button>
        </div>
      </>
    );
  }
  return (
    <>
      <h1>Render selesai</h1>
      <video className="result" controls src={`${convertFileSrc(plan.output)}?v=${job.started}`} />
      <span>{file} · {plan.width} × {plan.height} · {size(job.size!)}</span>
      <span className="muted">Disimpan di {folder} · encoder {job.encoder}</span>
      <div className="actions">
        <div className="spacer" />
        <button onClick={() => api.revealFile(plan.output).catch(fail)}>Buka folder</button>
        <button onClick={() => { reset(); hide(); useExport.setState({ thumbnailAsked: true }); }}>Buat thumbnail</button>
        <button className="primary" onClick={() => { reset(); hide(); }}>Kembali ke editor</button>
      </div>
    </>
  );
}

export function ExportDialog() {
  const visible = useExport((s) => s.visible);
  const job = useExport((s) => s.job);
  const open = useStore((s) => s.open);
  if (!visible || (!job && !open)) return null;
  return (
    <div className="modal">
      <div className="dialog">
        {!job ? <ExportForm /> : job.status === "running" ? <Running job={job} /> : <Finished job={job} />}
      </div>
    </div>
  );
}
