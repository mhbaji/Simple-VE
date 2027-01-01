// Teks digambar di kanvas pada ukuran hasil ekspor. Preview menampilkan gambar
// yang sama (diperkecil), jadi posisi dan pemenggalan barisnya pasti sama.
import type { TextStyle } from "./types";

export const FONTS = ["Segoe UI", "Arial", "Verdana", "Georgia", "Times New Roman", "Impact", "Consolas", "Comic Sans MS"];

const cache = new Map<string, HTMLCanvasElement>();

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  return text.split("\n").flatMap((line) => {
    const out: string[] = [];
    let current = "";
    for (const word of line.split(" ")) {
      const next = current ? `${current} ${word}` : word;
      if (current && ctx.measureText(next).width > max) {
        out.push(current);
        current = word;
      } else current = next;
    }
    return [...out, current];
  });
}

export function textImage(style: TextStyle, frame: { width: number; height: number }): HTMLCanvasElement {
  const key = JSON.stringify([style, frame.width, frame.height]);
  const cached = cache.get(key);
  if (cached) return cached;

  const px = (style.size * Math.min(frame.width, frame.height)) / 500;
  const font = `${style.bold ? 800 : 400} ${px}px "${style.font}", sans-serif`;
  const canvas = document.createElement("canvas");
  let ctx = canvas.getContext("2d")!;
  ctx.font = font;
  const lines = wrap(ctx, style.content || " ", frame.width * 0.9);
  const pad = px * 0.3;
  const lineHeight = px * 1.25;
  const even = (n: number) => Math.ceil(n / 2) * 2;
  canvas.width = even(Math.max(...lines.map((l) => ctx.measureText(l).width)) + pad * 2);
  canvas.height = even(lines.length * lineHeight + pad * 2);

  ctx = canvas.getContext("2d")!;
  if (style.background) {
    ctx.fillStyle = style.backgroundColor;
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, px * 0.2);
    ctx.fill();
  }
  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = style.color;
  if (style.shadow) {
    ctx.shadowColor = "rgba(0,0,0,0.85)";
    ctx.shadowBlur = px * 0.12;
    ctx.shadowOffsetY = px * 0.05;
  }
  lines.forEach((line, i) => ctx.fillText(line, canvas.width / 2, pad + lineHeight * (i + 0.5)));

  if (cache.size > 100) cache.clear();
  cache.set(key, canvas);
  return canvas;
}

/** Posisi gambar teks di bingkai: `x`/`y` adalah geseran dari tengah. */
export function textPlacement(image: { width: number; height: number }, frame: { width: number; height: number }, x: number, y: number) {
  return {
    left: (frame.width - image.width) / 2 + x * frame.width,
    top: (frame.height - image.height) / 2 + y * frame.height,
    width: image.width,
    height: image.height,
  };
}

/** Untuk rencana ekspor: PNG base64 beserta posisinya. */
export function renderText(style: TextStyle, frame: { width: number; height: number }, x: number, y: number) {
  const image = textImage(style, frame);
  return { png: image.toDataURL("image/png").split(",")[1], ...textPlacement(image, frame, x, y) };
}

export const TEXT_PRESETS: { label: string; y: number; style: TextStyle }[] = (
  [
    ["Judul besar", -0.28, 56, true, false],
    ["Subjudul", -0.18, 40, true, false],
    ["Teks biasa", 0, 28, false, false],
    ["Label", 0.22, 24, true, true],
  ] as const
).map(([label, y, size, bold, background]) => ({
  label,
  y,
  style: {
    content: label,
    font: "Segoe UI",
    size,
    color: "#ffffff",
    bold,
    shadow: !background,
    background,
    backgroundColor: "#101216",
  },
}));
