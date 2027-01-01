// Dijalankan aplikasi sekali per aset. Argumen: file JSON; hasil: baris JSON di stdout.
// Pekerjaan: {template, props, alpha, output, poster}
import { bundle } from "@remotion/bundler";
import { ensureBrowser, renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

/** Bundle sekali; dibuat ulang hanya kalau template berubah. */
async function bundled() {
  const here = dirname(fileURLToPath(import.meta.url));
  const hash = createHash("sha1");
  for (const file of ["index.tsx", "templates.tsx"]) hash.update(readFileSync(join(here, file)));
  const out = join(tmpdir(), `simpleve-remotion-${hash.digest("hex").slice(0, 12)}`);
  if (!existsSync(join(out, "index.html"))) {
    const building = `${out}-${process.pid}`;
    await bundle({ entryPoint: join(here, "index.tsx"), outDir: building, onProgress: (p) => send({ progress: (p / 100) * 0.3 }) });
    rmSync(out, { recursive: true, force: true });
    renameSync(building, out);
  }
  return out;
}

try {
  const job = JSON.parse(readFileSync(process.argv[2], "utf8"));
  send({ progress: 0.01 });
  await ensureBrowser();
  const serveUrl = await bundled();
  const composition = await selectComposition({ serveUrl, id: job.template, inputProps: job.props });
  await renderMedia({
    serveUrl,
    composition,
    inputProps: job.props,
    outputLocation: job.output,
    // Aset tembus pandang: VP9 dengan alpha, bisa diputar di preview dan ditumpuk FFmpeg.
    ...(job.alpha
      ? { codec: "vp9", pixelFormat: "yuva420p", imageFormat: "png" }
      : { codec: "h264", pixelFormat: "yuv420p", colorSpace: "bt709", hardwareAcceleration: "if-possible" }),
    muted: true,
    logLevel: "error",
    onProgress: ({ progress }) => send({ progress: 0.3 + progress * 0.65 }),
  });
  await renderStill({
    serveUrl,
    composition,
    inputProps: job.props,
    output: job.poster,
    frame: Math.floor(composition.durationInFrames / 2),
    scale: 0.25,
    logLevel: "error",
  });
  send({ result: { duration: composition.durationInFrames / composition.fps } });
} catch (error) {
  send({ error: `Render aset gagal: ${error instanceof Error ? error.message : error}` });
  process.exitCode = 1;
}
