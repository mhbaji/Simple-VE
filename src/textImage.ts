// Teks digambar di kanvas pada ukuran hasil ekspor. Preview menampilkan gambar
// yang sama (diperkecil), jadi posisi dan pemenggalan barisnya pasti sama.
import { captionTextStyle } from "./state/captions";
import type { CaptionStyle, TextStyle } from "./types";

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

export interface Highlight {
  word: number;
  color: string;
}

export function textImage(
  style: TextStyle,
  frame: { width: number; height: number },
  highlight?: Highlight,
): HTMLCanvasElement {
  const key = JSON.stringify([style, frame.width, frame.height, highlight]);
  const cached = cache.get(key);
  if (cached) return cached;

  const short = Math.min(frame.width, frame.height);
  const px = (style.size * short) / 500;
  const fontAt = (size: number) => `${style.bold ? 800 : 400} ${size}px "${style.font}", sans-serif`;
  const font = fontAt(px);
  const canvas = document.createElement("canvas");
  let ctx = canvas.getContext("2d")!;
  // Baris dipenggal pada ukuran acuan 1080p, supaya sama di semua resolusi ekspor.
  ctx.font = fontAt((style.size * 1080) / 500);
  const lines = wrap(ctx, style.content || " ", ((frame.width * 1080) / short) * 0.9);
  ctx.font = font;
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
  if (!highlight) lines.forEach((line, i) => ctx.fillText(line, canvas.width / 2, pad + lineHeight * (i + 0.5)));
  else {
    // Kata digambar satu per satu; posisinya sama untuk setiap kata yang disorot.
    ctx.textAlign = "left";
    let index = 0;
    lines.forEach((line, i) => {
      const y = pad + lineHeight * (i + 0.5);
      const left = (canvas.width - ctx.measureText(line).width) / 2;
      const parts = line.split(" ");
      parts.forEach((word, j) => {
        if (!word) return;
        const x = left + ctx.measureText(parts.slice(0, j).map((p) => `${p} `).join("")).width;
        const active = index++ === highlight.word;
        ctx.save();
        if (active) {
          ctx.shadowColor = "transparent";
          ctx.fillStyle = highlight.color;
          ctx.beginPath();
          ctx.roundRect(x - px * 0.12, y - px * 0.6, ctx.measureText(word).width + px * 0.24, px * 1.2, px * 0.15);
          ctx.fill();
          ctx.fillStyle = "#101216";
        }
        ctx.fillText(word, x, y);
        ctx.restore();
      });
    });
  }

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

/** Gambar satu caption; `word` -1 berarti tanpa sorot. */
export function captionImage(
  style: CaptionStyle,
  text: string,
  word: number,
  frame: { width: number; height: number },
) {
  const highlight = style.highlight && word >= 0 ? { word, color: style.highlightColor } : undefined;
  return textImage(captionTextStyle(style, text), frame, highlight);
}

/** Caption untuk ekspor: satu pita selebar bingkai per teks; gambar pertama kosong. */
export function renderCaptions(
  items: { text: string; word: number }[],
  style: CaptionStyle,
  frame: { width: number; height: number },
) {
  const images = items.map(({ text, word }) => captionImage(style, text, word, frame));
  const height = Math.max(...images.map((i) => i.height));
  const canvas = document.createElement("canvas");
  canvas.width = frame.width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const draw = (image?: HTMLCanvasElement) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (image) ctx.drawImage(image, (frame.width - image.width) / 2, (height - image.height) / 2);
    return canvas.toDataURL("image/png").split(",")[1];
  };
  return { images: [draw(), ...images.map(draw)], top: Math.round((frame.height - height) / 2 + style.y * frame.height) };
}
