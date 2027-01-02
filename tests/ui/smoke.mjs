// Uji tampilan: menjalankan aplikasi dengan data sementara, menjelajahi layarnya,
// dan gagal jika muncul layar error, error di konsol, atau pesan error.
//
//   npm run uji:tampilan
//   npm run uji:tampilan -- --sisipkan-bug   (pembuktian: harus GAGAL)
//
// Tidak menyentuh pengaturan, project, atau aplikasi yang sedang Anda pakai.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const DEV_URL = "http://localhost:1420";
const PORT = 9339;
const insertBug = process.argv.includes("--sisipkan-bug");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const children = [];

async function waitFor(check, label, seconds = 60) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(200)) {
    const value = await check().catch(() => null);
    if (value) return value;
  }
  throw new Error(`Terlalu lama menunggu: ${label}`);
}
const answers = (url) => fetch(url).then((r) => r.ok, () => false);

function build() {
  // Folder build sendiri, supaya tidak berebut dengan `tauri dev` yang sedang jalan.
  const target = join(root, "src-tauri", "target", "uji");
  console.log("Menyiapkan aplikasi uji (pertama kali bisa beberapa menit)...");
  execFileSync("cargo", ["build", "--quiet", "--manifest-path", join(root, "src-tauri", "Cargo.toml"), "--target-dir", target],
    { stdio: "inherit" });
  return join(target, "debug", "simple-ve.exe");
}

function makeVideo(file, source, seconds) {
  execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", source, "-f", "lavfi", "-i", "sine=frequency=300",
    "-t", String(seconds), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", file]);
}

/** Koneksi ke jendela aplikasi lewat protokol DevTools. */
async function connect() {
  const page = await waitFor(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    return list.find((t) => t.type === "page" && t.url.startsWith(DEV_URL));
  }, "jendela aplikasi");
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, reject) => { socket.onopen = r; socket.onerror = reject; });
  let id = 0;
  const waiting = new Map();
  const problems = [];
  const listeners = {};
  socket.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) return waiting.get(m.id)?.(m);
    if (m.method === "Runtime.exceptionThrown") {
      problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    }
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      problems.push(m.params.args.map((a) => a.description ?? a.value).join(" "));
    }
    listeners[m.method]?.(m.params);
  };
  const send = (method, params = {}) => new Promise((resolve) => {
    waiting.set(++id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });
  await send("Runtime.enable");
  return { send, problems, listeners };
}

/** Kembalikan bug lama (layar hitam di klip terakhir) hanya di aplikasi uji ini. */
async function sabotage({ send, listeners }) {
  let done = false;
  listeners["Fetch.requestPaused"] = async ({ requestId }) => {
    const { result } = await send("Fetch.getResponseBody", { requestId });
    const source = Buffer.from(result.body, result.base64Encoded ? "base64" : "utf8").toString("utf8");
    const broken = source.replace("!clip?.dissolve || !prev", "!prev || !clip.dissolve");
    done ||= broken !== source;
    await send("Fetch.fulfillRequest", {
      requestId, responseCode: 200, body: Buffer.from(broken).toString("base64"),
      responseHeaders: [{ name: "Content-Type", value: "text/javascript" }],
    });
  };
  await send("Fetch.enable", { patterns: [{ urlPattern: "*/src/render.ts*", requestStage: "Response" }] });
  await send("Page.reload", { ignoreCache: true });
  await waitFor(async () => done, "bug tersisip (baris di render.ts berubah?)", 30);
}

// Fungsi bantu yang dijalankan di dalam aplikasi.
const HELPERS = `
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, label, tries = 300) => { for (let i = 0; i < tries; i++) { const v = f(); if (v) return v; await sleep(200); } throw new Error("terlalu lama: " + label); };
  const S = () => window.simpleve.getState();
  const button = (text) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === text || b.getAttribute("aria-label") === text);
  const click = async (text) => { const b = await until(() => button(text), "tombol " + text); if (b.disabled) throw new Error("tombol mati: " + text); b.click(); await sleep(400); };
  const doc = () => S().open.history.doc;
  /** "video" = baris utama; "overlay" = baris gambar di atasnya; "audio" = semua baris audio. */
  const rows = (kind) => doc().tracks.filter((t) => kind === "video" ? t.main : kind === "overlay" ? t.kind === "visual" && !t.main : t.kind === "audio");
  const clips = (kind) => rows(kind).flatMap((t) => t.clips);
  /** Seret klip di timeline ke baris lain. */
  const dragTo = async (title, row, dx = 0) => {
    const clip = await until(() => [...document.querySelectorAll(".clip")].find((c) => c.title === title), "klip " + title);
    const lane = document.querySelector('[data-track="' + row + '"]');
    lane.scrollIntoView({ block: "nearest" }); await sleep(100);
    const a = clip.getBoundingClientRect(), b = lane.getBoundingClientRect();
    const at = (x, y) => ({ bubbles: true, button: 0, clientX: x, clientY: y });
    const x = a.x + 20;
    clip.dispatchEvent(new PointerEvent("pointerdown", at(x, a.y + a.height / 2)));
    window.dispatchEvent(new PointerEvent("pointermove", at(x + dx, b.y + b.height / 2)));
    await sleep(100);
    window.dispatchEvent(new PointerEvent("pointerup", at(x + dx, b.y + b.height / 2)));
    await sleep(400);
  };
  const end = () => Math.max(...doc().tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)));
  /** Putar melewati akhir video. */
  const playToEnd = async () => {
    const total = end();
    S().seek(Math.max(0, total - 2.5)); await sleep(600);
    await click("Putar");
    await until(() => !S().playing, "pemutaran selesai");
    if (Math.abs(S().time - total) > 0.1) throw new Error("berhenti di " + S().time + " dari " + total);
    for (const t of [total, 0]) { S().seek(t); await sleep(400); }
  };
`;

function steps(videos) {
  const menus = `for (const name of ["Teks", "Caption", "Suara", "Aset", "Audio", "Atur", "Media"]) await click(name);`;
  const select = (kind, i) => `window.simpleve.setState({ selected: [clips("${kind}")[${i}].id] }); await sleep(300); await click("Advance"); await click("Dasar");`;
  return [
    ["daftar project terbuka", `await until(() => window.simpleve?.getState().settings && button("Project baru"), "daftar project");`],
    ["pengaturan", `await click("Pengaturan"); await click("Kembali");`],
    ["project baru dan semua menu saat kosong", `await click("Project baru"); await click("Buat"); await until(() => S().open, "project"); ${menus}`],
    ["satu klip: impor, pilih, putar sampai habis", `await S().importFiles([${JSON.stringify(videos[0])}]); await sleep(1500); ${select("video", 0)} await playToEnd();`],
    ["dua klip: potong dan putar", `await S().importFiles([${JSON.stringify(videos[1])}]); await sleep(500);
      S().dispatch({ type: "addClip", clipId: "dua", mediaId: doc().media[1].id });
      S().seek(1.5); S().splitAtPlayhead(); await sleep(300); await playToEnd();`],
    ["cross dissolve, juga di klip terakhir", `const last = clips("video").length - 1; ${select("video", "last")} await click("Cross dissolve dari klip sebelumnya"); await playToEnd();`],
    ["teks, kotak blur, dan caption", `S().seek(0.5); await click("Teks");
      S().addText({ content: "Uji", font: "Segoe UI", size: 40, color: "#ffffff", bold: true, shadow: true, background: false, backgroundColor: "#000000" }, 0.2);
      await click("Media"); window.simpleve.setState({ selected: [] }); await sleep(300); await click("Tambah kotak blur");
      S().dispatch({ type: "addCaptions", items: [{ id: "cc", start: 0.2, end: 2, text: "Caption uji coba" }], replace: false });
      ${select("overlay", 0)} await playToEnd(); await click("Caption"); await click("Media");`],
    ["pasangan gambar dan suara, banyak baris, seret antar baris", `
      if (clips("audio").length !== clips("video").length) throw new Error("suara tidak terpisah: " + clips("audio").length);
      for (const v of clips("video")) if (!clips("audio").some((a) => a.link === v.link && a.start === v.start && a.duration === v.duration)) throw new Error("pasangan tidak sejajar");
      await click("+ Gambar"); await click("+ Audio"); const top = doc().tracks[0].id, bottom = doc().tracks.at(-1).id;
      const first = clips("video")[0], name = doc().media.find((m) => m.id === first.mediaId).name;
      await dragTo(name, top, 60);
      const up = doc().tracks[0].clips[0];
      if (!up || up.id !== first.id) throw new Error("klip tidak pindah ke baris atas");
      if (clips("audio").find((a) => a.link === up.link).start !== up.start) throw new Error("suara tidak ikut");
      S().seek(up.start + 0.2); await sleep(600); await playToEnd();
      window.simpleve.setState({ selected: [up.id] }); await sleep(300); await click("Lepas pasangan");
      if (doc().tracks[0].clips[0].link) throw new Error("pasangan belum lepas");
      await playToEnd(); await click("Undo"); await click("Undo"); await click("Undo"); await click("Undo");
      await click("Hapus baris Audio " + rows("audio").length).catch(() => {});`],
    ["rasio, grid, dan area aman", `for (const name of ["16:9", "9:16", "Grid", "Area aman", "Grid", "Area aman"]) await click(name);`],
    // Dimatikan lagi sebelum jeda habis, jadi model tidak dijalankan di sini.
    ["tombol auto caption: bawaan mati, bisa dinyalakan dan dimatikan", `
      if (button("Auto caption mati")?.getAttribute("aria-pressed") !== "false") throw new Error("bawaannya harus mati");
      const count = doc().tracks.flatMap((t) => t.clips).filter((c) => c.caption !== undefined).length;
      await click("Auto caption mati"); await click("Auto caption nyala");
      if (S().open.autoCaption) throw new Error("tidak mati");
      if (doc().tracks.flatMap((t) => t.clips).filter((c) => c.caption !== undefined).length !== count) throw new Error("caption berubah");`],
    ["undo dan redo", `await click("Undo"); await click("Undo"); await click("Redo"); await click("Redo");`],
    ["semua menu saat berisi", menus],
    ["preview dilepas ke jendela sendiri, lalu dikembalikan", `window.previewWindow = null; await click("Lepas");
      const popup = await until(() => window.previewWindow, "jendela preview");
      const inside = (s) => popup.document.querySelector(s);
      await until(() => inside(".frame video")?.readyState >= 2 && inside(".frame").clientWidth > 100, "preview di jendela baru");
      if (document.querySelector(".preview")) throw new Error("preview masih ada di jendela utama");
      await click("Audio"); await click("Media");
      S().seek(0); await sleep(300); inside("button.play").click();
      // Mulainya bisa terlambat saat komputer sibuk, jadi ditunggu, bukan dijatah waktu pas.
      await until(() => S().playing && S().time >= 0.7, "berputar di jendela terpisah", 50);
      popup.document.body.dispatchEvent(new popup.KeyboardEvent("keydown", { key: " ", bubbles: true })); await sleep(300);
      if (S().playing) throw new Error("Spasi tidak jalan di jendela terpisah");
      [...popup.document.querySelectorAll("button")].find((b) => b.textContent === "Kembalikan").click();
      await until(() => document.querySelector(".preview-column .frame video") && popup.closed !== undefined, "preview kembali"); await playToEnd();
      window.previewWindow = null; await click("Lepas"); const again = await until(() => window.previewWindow, "jendela preview kedua");
      await until(() => again.document.querySelector(".frame video"), "preview di jendela kedua");
      await window.__TAURI_INTERNALS__.invoke("close_preview"); await until(() => document.querySelector(".preview-column"), "kembali setelah jendela ditutup");`],
    ["thumbnail", `await click("Thumbnail"); await until(() => document.querySelectorAll(".strip img").length === 6, "cuplikan thumbnail"); await click("Media");`],
    ["ekspor", `await click("Ekspor"); await click("Mulai render");
      await until(() => /Render selesai|Render gagal/.test(document.querySelector(".modal")?.innerText ?? ""), "render");
      if (!document.querySelector(".modal").innerText.includes("Render selesai")) throw new Error(document.querySelector(".modal").innerText);
      await click("Kembali ke editor");`],
    ["timeline dikosongkan", `S().dispatch({ type: "remove", clipIds: doc().tracks.flatMap((t) => t.clips.map((c) => c.id)) }); await sleep(500); ${menus}
      await click("Daftar project"); await until(() => button("Project baru"), "daftar project");`],
  ];
}

// Dilihat setelah tiap langkah.
const SCREEN = `(() => {
  const crash = document.querySelector(".crash textarea");
  if (crash) return "layar error: " + crash.value.split("\\n").slice(0, 3).join(" | ");
  if (!document.getElementById("root").children.length) return "jendela kosong";
  return document.querySelector(".error span")?.textContent ?? "";
})()`;

async function main() {
  const work = mkdtempSync(join(tmpdir(), "simpleve-uji-"));
  const data = join(work, "data");
  mkdirSync(join(data, "config"), { recursive: true });
  writeFileSync(join(data, "config", "settings.json"), JSON.stringify({ mcpEnabled: false }));
  const videos = [join(work, "satu.mp4"), join(work, "dua.mp4")];
  makeVideo(videos[0], "testsrc2=s=1280x720:r=30", 4);
  makeVideo(videos[1], "smptebars=s=720x1280:r=30", 3);
  const exe = build();
  if (await answers(`http://127.0.0.1:${PORT}/json`)) throw new Error(`Port ${PORT} sedang dipakai; tutup aplikasi uji yang lain.`);
  if (!(await answers(DEV_URL))) {
    children.push(spawn(process.execPath, [join(root, "node_modules", "vite", "bin", "vite.js")], { cwd: root, stdio: "ignore" }));
    await waitFor(() => answers(DEV_URL), "server tampilan");
  }
  children.push(spawn(exe, [], {
    stdio: "ignore",
    env: {
      ...process.env,
      SIMPLEVE_DATA_DIR: data,
      WEBVIEW2_USER_DATA_FOLDER: join(work, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
    },
  }));

  const app = await connect();
  if (insertBug) await sabotage(app);
  const evaluate = async (expression) => {
    const reply = await app.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    const { result } = reply;
    if (!result) throw new Error(reply.error?.message ?? "aplikasi tidak menjawab");
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description?.split("\n")[0] ?? result.exceptionDetails.text);
    }
    return result.result.value;
  };

  // Jangan menilai layar sebelum aplikasinya selesai dimuat.
  await waitFor(() => evaluate("!!(window.simpleve?.getState().settings && document.getElementById('root').children.length)"), "tampilan pertama", 180);

  let failed = null;
  for (const [name, code] of steps(videos)) {
    let problem = "";
    try {
      await evaluate(`(async () => {${HELPERS}\n${code}})()`);
    } catch (error) {
      problem = error.message;
    }
    await sleep(300);
    // Layar error menjelaskan lebih banyak daripada langkah yang macet karenanya.
    problem = (await evaluate(SCREEN)) || app.problems[0]?.split("\n")[0] || problem;
    console.log(`${problem ? "GAGAL" : "lolos"}  ${name}${problem ? `\n       ${problem}` : ""}`);
    if (problem) {
      failed = { name, shot: join(tmpdir(), "simpleve-uji-gagal.png") };
      const { result } = await app.send("Page.captureScreenshot", { format: "png" });
      writeFileSync(failed.shot, Buffer.from(result.data, "base64"));
      break;
    }
  }
  if (!failed && !existsSync(join(data, "hasil"))) failed = { name: "folder hasil ekspor tidak ada" };

  await stop();
  try {
    rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 });
  } catch {
    console.log(`Folder sementara belum bisa dihapus: ${work}`);
  }
  console.log(failed ? `\nUJI TAMPILAN GAGAL di "${failed.name}". ${failed.shot ? `Gambar: ${failed.shot}` : ""}` : "\nUJI TAMPILAN LOLOS");
  process.exit(failed ? 1 : 0);
}

/** Hentikan hanya proses yang dijalankan skrip ini. */
async function stop() {
  for (const child of children.splice(0).reverse()) {
    if (child.exitCode !== null) continue;
    const closed = new Promise((r) => child.once("exit", r));
    // /T: termasuk proses WebView2 milik aplikasi uji.
    try {
      execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      child.kill();
    }
    await closed;
  }
}

main().catch(async (error) => {
  console.error(`Uji tampilan tidak bisa dijalankan: ${error.message}`);
  await stop();
  process.exit(2);
});
