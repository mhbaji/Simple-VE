import type { ComponentProps, CSSProperties, RefObject } from "react";
import { cssFilter, place, rotatedSize } from "../render";
import type { Clip, Media } from "../types";

/** Latar blur: gambar yang sama diperbesar menutupi bingkai. */
export function drawCover(el: HTMLVideoElement | null, target: HTMLCanvasElement | null, clip?: Clip, media?: Media) {
  if (!el || !target || !clip || !media || clip.background !== "blur" || el.readyState < 2) return;
  const ctx = target.getContext("2d")!;
  const source = rotatedSize(media, clip.rotate);
  const { crop } = clip;
  const cw = source.width * (1 - crop.left - crop.right);
  const ch = source.height * (1 - crop.top - crop.bottom);
  const scale = Math.max(target.width / cw, target.height / ch);
  const fullW = source.width * scale;
  const fullH = source.height * scale;
  const left = (target.width - cw * scale) / 2 - crop.left * fullW;
  const top = (target.height - ch * scale) / 2 - crop.top * fullH;
  const turned = clip.rotate % 180 !== 0;
  const [w, h] = turned ? [fullH, fullW] : [fullW, fullH];
  ctx.save();
  ctx.translate(left + fullW / 2, top + fullH / 2);
  ctx.scale(clip.flip ? -1 : 1, 1);
  ctx.rotate((clip.rotate * Math.PI) / 180);
  ctx.drawImage(el, -w / 2, -h / 2, w, h);
  ctx.restore();
}

interface Props {
  clip?: Clip;
  media?: Media;
  size: { width: number; height: number };
  ratio: "9:16" | "16:9";
  src?: string;
  video: RefObject<HTMLVideoElement | null>;
  canvas: RefObject<HTMLCanvasElement | null>;
  style: CSSProperties;
  events?: ComponentProps<"video">;
}

/** Satu klip video sebagai gambar penuh: latar, lalu gambarnya. */
export function Picture({ clip, media, size, ratio, src, video, canvas, style, events }: Props) {
  const picture = clip && media && size.width ? place(size, media, clip) : null;
  let full = { left: 0, top: 0, width: 0, height: 0 };
  if (picture && clip) {
    const { crop } = clip;
    const width = picture.width / (1 - crop.left - crop.right);
    const height = picture.height / (1 - crop.top - crop.bottom);
    full = { left: -crop.left * width, top: -crop.top * height, width, height };
  }
  const turned = !!clip && clip.rotate % 180 !== 0;

  return (
    <div className="layer" style={{ background: clip?.background === "color" ? clip.color : "#000", ...style }}>
      {clip?.background === "blur" && (
        <canvas ref={canvas} className="blur-bg"
          width={ratio === "9:16" ? 90 : 160} height={ratio === "9:16" ? 160 : 90}
          style={{ filter: `blur(${size.width * 0.03}px) ${cssFilter(clip.adjust) ?? ""}` }} />
      )}
      <div className="picture" style={picture ? { ...picture, filter: cssFilter(clip?.adjust) } : { display: "none" }}>
        <div style={{ position: "absolute", ...full }}>
          {src && (
            <video ref={video} src={src} preload="auto" crossOrigin="anonymous"
              style={{
                width: turned ? full.height : full.width,
                height: turned ? full.width : full.height,
                transform: `translate(-50%, -50%) scaleX(${clip?.flip ? -1 : 1}) rotate(${clip?.rotate ?? 0}deg)`,
              }}
              {...events} />
          )}
        </div>
      </div>
    </div>
  );
}
