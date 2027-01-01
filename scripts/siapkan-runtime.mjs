// Kumpulkan yang dibutuhkan aplikasi terpasang ke src-tauri/runtime:
// skrip services/ dan remotion/, paket produksi, dan Chrome Headless Shell.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = join(root, "src-tauri", "runtime");
const skip = (path) => !["__pycache__", ".cache"].includes(basename(path));
const copy = (from) => cpSync(join(root, from), join(out, from), { recursive: true, filter: skip });

const browser = "node_modules/.remotion";
if (!existsSync(join(root, browser))) {
  throw new Error("Chrome Headless Shell belum ada. Buat satu aset di aplikasi, atau jalankan: npx remotion browser ensure");
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
copy("services");
copy("remotion");
copy(browser);

const { packages } = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
let count = 0;
for (const [path, info] of Object.entries(packages)) {
  // Paket di dalam paket lain sudah ikut tersalin bersama induknya.
  if (!path || info.dev || path.lastIndexOf("node_modules/") > 0 || !existsSync(join(root, path))) continue;
  copy(path);
  count++;
}
writeFileSync(join(out, "package.json"), JSON.stringify({ name: "simple-ve-runtime", private: true, type: "module" }));
console.log(`runtime siap: ${count} paket`);
