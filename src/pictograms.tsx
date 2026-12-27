import Svg, { Circle, Ellipse, G, Line, Path, Rect, Text as SvgText } from "react-native-svg";
import { PICTOGRAMS, type Mode, type PictogramSpec } from "./pictogram-shapes";
export { PICTOGRAMS, type PictogramId, type PictogramSpec } from "./pictogram-shapes";

function paint(mode: Mode | undefined, ink: string, accent: string, muted: string, bg: string) {
  switch (mode ?? "s") {
    case "a":
      return { fill: accent, fillOpacity: 0.22, stroke: ink };
    case "af":
      return { fill: accent, fillOpacity: 0.35, stroke: "none" };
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
}: {
  spec: PictogramSpec;
  size?: number;
  ink: string;
  accent: string;
  muted: string;
  bg: string;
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
        <Path d="M18 30a6 6 0 0 0 4 5" fill="none" stroke={spec.light ? muted : "#fff"} strokeOpacity={0.75} strokeWidth={2.2} strokeLinecap="round" />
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
          rx={spec.numeric ? 10 : 8}
          fill={accent}
          fillOpacity={0.18}
          stroke={ink}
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
      <G strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round">
        {shapes.map((shape, i) => {
          const kind = shape[0];
          if (kind === "p") {
            const p = paint(shape[2], ink, accent, muted, bg);
            return <Path key={i} d={shape[1]} {...p} />;
          }
          if (kind === "c") {
            const p = paint(shape[4], ink, accent, muted, bg);
            return <Circle key={i} cx={shape[1]} cy={shape[2]} r={shape[3]} {...p} />;
          }
          if (kind === "r") {
            const p = paint(shape[6], ink, accent, muted, bg);
            return <Rect key={i} x={shape[1]} y={shape[2]} width={shape[3]} height={shape[4]} rx={shape[5] ?? 0} {...p} />;
          }
          if (kind === "e") {
            const p = paint(shape[5], ink, accent, muted, bg);
            return <Ellipse key={i} cx={shape[1]} cy={shape[2]} rx={shape[3]} ry={shape[4]} {...p} />;
          }
          const p = paint(shape[5], ink, accent, muted, bg);
          return <Line key={i} x1={shape[1]} y1={shape[2]} x2={shape[3]} y2={shape[4]} stroke={p.stroke} />;
        })}
      </G>
    </Svg>
  );
}
