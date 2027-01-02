import Svg, { Path } from "react-native-svg";

/** Outlines on a 24px grid, drawn with a 2px round stroke. */
const PATHS = {
  signs: "M12 7v14M3 18V4h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5v14h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z",
  settings: "M4 6h9m4 0h3M4 12h3m4 0h9M4 18h9m4 0h3M15 4v4M9 10v4M15 16v4",
  zoom: "M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm10 18-4.3-4.3M11 8v6M8 11h6",
  send: "M12 19V5m-7 7 7-7 7 7",
  mic: "M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4",
  stop: "M7 7h10v10H7z",
  speaker: "M11 5 6 9H3v6h3l5 4zm4.5 3.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14",
  close: "M18 6 6 18M6 6l12 12",
  grid: "M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z",
  list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
  back: "M15 18l-6-6 6-6",
  chevron: "M9 18l6-6-6-6",
  flag: "M5 21V4h11l-2 4.5L16 13H5",
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, color, size = 20 }: { name: IconName; color: string; size?: number }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d={PATHS[name]} />
    </Svg>
  );
}
