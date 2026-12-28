import Svg, { Circle, Ellipse, G, Line, Path, Rect, Text as SvgText } from "react-native-svg";
import { PICTOGRAMS, type Mode, type PictogramSpec } from "./pictogram-shapes";
export { PICTOGRAMS, type PictogramId, type PictogramSpec } from "./pictogram-shapes";

// Semantic multicolor tokens tuned for high figure-ground clarity on both light and dark cards.
const FILLS: Record<string, readonly [light: string, dark: string]> = {
  red: ["#ef4444", "#f87171"],
  ora: ["#f97316", "#fb923c"],
  yel: ["#facc15", "#fde047"],
  grn: ["#22c55e", "#4ade80"],
  dgrn: ["#15803d", "#22c55e"],
  blu: ["#3b82f6", "#60a5fa"],
  sky: ["#38bdf8", "#7dd3fc"],
  ind: ["#6366f1", "#818cf8"],
  pur: ["#a855f7", "#c084fc"],
  pnk: ["#f472b6", "#f9a8d4"],
  brn: ["#92400e", "#b45309"],
  tan: ["#f5cfa0", "#fde2b8"],
  gry: ["#94a3b8", "#cbd5e1"],
  drk: ["#475569", "#64748b"],
  w: ["#ffffff", "#f8fafc"],
};

const STROKES: Record<string, readonly [light: string, dark: string]> = {
  red_s: ["#dc2626", "#f87171"],
  ora_s: ["#ea580c", "#fb923c"],
  yel_s: ["#ca8a04", "#fde047"],
  grn_s: ["#16a34a", "#4ade80"],
  blu_s: ["#2563eb", "#60a5fa"],
  sky_s: ["#0284c7", "#7dd3fc"],
  pur_s: ["#9333ea", "#c084fc"],
  pnk_s: ["#db2777", "#f472b6"],
  brn_s: ["#78350f", "#c26a26"],
  w_s: ["#ffffff", "#ffffff"],
  ink_s: ["#0f172a", "#0f172a"],
};

function paint(mode: Mode | undefined, ink: string, accent: string, muted: string, bg: string, dark: boolean) {
  const m = mode ?? "s";
  const slot = dark ? 1 : 0;
  const fillStroke = dark ? "#0f172a" : "#1e293b";

  if (m in FILLS) {
    const stroke = m === "drk" && dark ? "#cbd5e1" : fillStroke;
    return { fill: FILLS[m]![slot], stroke };
  }
  if (m in STROKES) {
    return { fill: "none", stroke: STROKES[m]![slot] };
  }
  if (m.endsWith("_f")) {
    const base = m.slice(0, -2);
    if (base in FILLS) return { fill: FILLS[base]![slot], stroke: "none" };
  }

  switch (m) {
    case "ink":
      return { fill: "#0f172a", stroke: "none" };
    case "a":
      return { fill: accent, fillOpacity: dark ? 0.85 : 0.78, stroke: fillStroke };
    case "af":
      return { fill: accent, fillOpacity: dark ? 0.9 : 0.82, stroke: "none" };
    case "f":
      return { fill: ink, stroke: "none" };
    case "m":
      return { fill: "none", stroke: muted };
    case "bg":
      return { fill: bg, stroke: ink };
    default:
      return { fill: "none", stroke: ink };
  }
}

export function Pictogram({
  spec,
  size = 44,
  ink,
  accent,
  muted,
  bg,
  dark = false,
}: {
  spec: PictogramSpec;
  size?: number;
  ink: string;
  accent: string;
  muted: string;
  bg: string;
  dark?: boolean;
}) {
  if (spec.kind === "swatch") {
    return (
      <Svg width={size} height={size} viewBox="0 0 48 48">
        <Path
          d="M24 7S11 21 11 29a13 13 0 0 0 26 0c0-8-13-22-13-22z"
          fill={spec.hex}
          stroke={ink}
          strokeWidth={spec.light ? 2.4 : 2}
          strokeLinejoin="round"
        />
        <Path
          d="M18 30a6 6 0 0 0 4 5"
          fill="none"
          stroke={spec.light ? muted : "#fff"}
          strokeOpacity={0.8}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      </Svg>
    );
  }

  if (spec.kind === "glyph") {
    const len = spec.text.length;
    const fontSize = len <= 1 ? 24 : len <= 2 ? 20 : len <= 3 ? 16 : 12;
    return (
      <Svg width={size} height={size} viewBox="0 0 48 48">
        <Rect
          x={6}
          y={6}
          width={36}
          height={36}
          rx={spec.numeric ? 11 : 9}
          fill={accent}
          fillOpacity={dark ? 0.28 : 0.2}
          stroke={accent}
          strokeWidth={2.2}
        />
        <SvgText
          x={24}
          y={24 + fontSize * 0.35}
          textAnchor="middle"
          fontSize={fontSize}
          fontWeight="800"
          fill={ink}
          fontFamily="Inter, Helvetica, Arial, sans-serif"
        >
          {spec.text}
        </SvgText>
      </Svg>
    );
  }

  const shapes = PICTOGRAMS[spec.id];
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <G strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round">
        {shapes.map((shape, i) => {
          const kind = shape[0];
          if (kind === "p") {
            const p = paint(shape[2], ink, accent, muted, bg, dark);
            return <Path key={i} d={shape[1]} {...p} />;
          }
          if (kind === "c") {
            const p = paint(shape[4], ink, accent, muted, bg, dark);
            return <Circle key={i} cx={shape[1]} cy={shape[2]} r={shape[3]} {...p} />;
          }
          if (kind === "r") {
            const p = paint(shape[6], ink, accent, muted, bg, dark);
            return (
              <Rect key={i} x={shape[1]} y={shape[2]} width={shape[3]} height={shape[4]} rx={shape[5] ?? 0} {...p} />
            );
          }
          if (kind === "e") {
            const p = paint(shape[5], ink, accent, muted, bg, dark);
            return <Ellipse key={i} cx={shape[1]} cy={shape[2]} rx={shape[3]} ry={shape[4]} {...p} />;
          }
          const p = paint(shape[5], ink, accent, muted, bg, dark);
          return <Line key={i} x1={shape[1]} y1={shape[2]} x2={shape[3]} y2={shape[4]} stroke={p.stroke} />;
        })}
      </G>
    </Svg>
  );
}
