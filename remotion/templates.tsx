// Template aset. Dipakai untuk preview di aplikasi (Player) dan untuk render.
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

export type TemplateId = "judul" | "lower-third" | "cta" | "latar";

// Pakai `type`, bukan `interface`: Remotion meminta Record<string, unknown>.
export type AssetProps = {
  text: string;
  subtext: string;
  color: string;
  duration: number; // detik
  ratio: "9:16" | "16:9";
};

export const FPS = 30;
export const frameOf = (ratio: AssetProps["ratio"]) =>
  ratio === "9:16" ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };

const FONT = '"Segoe UI", Arial, sans-serif';

/** Gerak masuk (0 → 1) dan pudar di 10 frame terakhir. */
function useMotion(delay = 0) {
  const frame = useCurrentFrame();
  const { fps, durationInFrames, width, height } = useVideoConfig();
  const enter = spring({ frame: frame - delay, fps, config: { damping: 14 } });
  const leave = interpolate(frame, [durationInFrames - 10, durationInFrames - 1], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return { frame, fps, enter, leave, unit: Math.min(width, height) / 100 };
}

function Judul({ text, subtext, color }: AssetProps) {
  const { enter, leave, unit } = useMotion();
  const line = useMotion(8).enter;
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", opacity: leave, fontFamily: FONT }}>
      <div style={{ transform: `scale(${0.6 + 0.4 * enter})`, opacity: enter, textAlign: "center", maxWidth: "86%" }}>
        <div style={{ background: color, color: "#fff", fontWeight: 800, fontSize: 9 * unit, lineHeight: 1.15,
          padding: `${2.5 * unit}px ${4 * unit}px`, borderRadius: 2 * unit, boxShadow: `0 ${unit}px ${4 * unit}px #0007` }}>
          {text}
        </div>
        <div style={{ height: 0.9 * unit, width: `${line * 60}%`, margin: `${2 * unit}px auto 0`, background: "#fff", borderRadius: unit }} />
        {subtext && (
          <div style={{ marginTop: 2 * unit, color: "#fff", fontSize: 4.5 * unit, fontWeight: 600, textShadow: "0 2px 12px #000c", opacity: line }}>
            {subtext}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
}

function LowerThird({ text, subtext, color }: AssetProps) {
  const { enter, leave, unit } = useMotion();
  const second = useMotion(6).enter;
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "flex-start", opacity: leave, fontFamily: FONT }}>
      <div style={{ margin: `0 0 ${24 * unit}px ${6 * unit}px`, maxWidth: "80%" }}>
        <div style={{ transform: `translateX(${(enter - 1) * 110}%)`, background: "#101216ee", color: "#fff", fontWeight: 800,
          fontSize: 5.6 * unit, padding: `${1.6 * unit}px ${3 * unit}px`, borderLeft: `${1.6 * unit}px solid ${color}` }}>
          {text}
        </div>
        {subtext && (
          <div style={{ display: "inline-block", transform: `translateX(${(second - 1) * 130}%)`, background: color, color: "#fff",
            fontSize: 3.6 * unit, fontWeight: 600, padding: `${0.8 * unit}px ${3 * unit}px` }}>
            {subtext}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
}

function Ajakan({ text, subtext, color }: AssetProps) {
  const { frame, fps, enter, leave, unit } = useMotion();
  const pulse = 1 + 0.04 * Math.sin((frame / fps) * Math.PI * 2.4);
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", opacity: leave, fontFamily: FONT }}>
      <div style={{ marginBottom: 20 * unit, textAlign: "center", transform: `scale(${enter * pulse})`, maxWidth: "86%" }}>
        <div style={{ background: color, color: "#fff", fontWeight: 800, fontSize: 5.8 * unit, padding: `${2.4 * unit}px ${6 * unit}px`,
          borderRadius: 20 * unit, boxShadow: `0 ${unit}px ${3 * unit}px #0008` }}>
          {text}
        </div>
        {subtext && (
          <div style={{ marginTop: 1.6 * unit, color: "#fff", fontSize: 3.6 * unit, fontWeight: 600, textShadow: "0 2px 10px #000c" }}>
            {subtext}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
}

const BLOBS = [
  [20, 25, 55, 0.9, 0],
  [80, 60, 65, 0.7, 2],
  [35, 85, 45, 1.2, 4],
];

function Latar({ color }: AssetProps) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const t = frame / fps;
  const unit = Math.min(width, height) / 100;
  return (
    <AbsoluteFill style={{ background: color }}>
      {BLOBS.map(([x, y, size, speed, phase], i) => (
        <div key={i} style={{
          position: "absolute",
          width: size * unit,
          height: size * unit,
          left: `${x + 12 * Math.sin(t * speed * 0.6 + phase)}%`,
          top: `${y + 8 * Math.cos(t * speed * 0.5 + phase)}%`,
          transform: "translate(-50%, -50%)",
          borderRadius: "50%",
          background: `radial-gradient(circle, ${i % 2 ? "#00000066" : "#ffffff44"} 0%, transparent 70%)`,
        }} />
      ))}
    </AbsoluteFill>
  );
}

export const TEMPLATES: Record<TemplateId, {
  label: string;
  kind: string;
  /** Latar tembus pandang (ditumpuk di atas video). */
  alpha: boolean;
  fields: ("text" | "subtext")[];
  component: (props: AssetProps) => React.ReactNode;
  defaults: Omit<AssetProps, "ratio">;
}> = {
  judul: { label: "Judul", kind: "Judul", alpha: true, fields: ["text", "subtext"], component: Judul,
    defaults: { text: "Judul video", subtext: "", color: "#6b4f86", duration: 3 } },
  "lower-third": { label: "Lower third", kind: "Lower third", alpha: true, fields: ["text", "subtext"], component: LowerThird,
    defaults: { text: "Nama pembicara", subtext: "Keterangan", color: "#34537a", duration: 4 } },
  cta: { label: "Call to action", kind: "Call to action", alpha: true, fields: ["text", "subtext"], component: Ajakan,
    defaults: { text: "Ikuti untuk lagi", subtext: "", color: "#7a5a22", duration: 3 } },
  latar: { label: "Latar animasi", kind: "Latar", alpha: false, fields: [], component: Latar,
    defaults: { text: "", subtext: "", color: "#2f6b55", duration: 10 } },
};
