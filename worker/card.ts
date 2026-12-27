import { shared } from "../src/share";

const WIDTH = 1200;
const HEIGHT = 630;
// Chat previews and grids crop to the centre square, 630px; text keeps inside it.
const SAFE_WIDTH = 580;
const MAX_LINES = 5;

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Rough Inter Black advances in em, erring wide, so an estimate is enough to fit capitals. */
export const width = (text: string) => [...text].reduce((em, c) => em + (/[MW@]/i.test(c) ? 1.05 : 0.76), 0);

function wrap(text: string, max: number) {
  const lines: string[] = [];
  for (const word of text.split(/\s+/)) {
    const last = lines.at(-1);
    if (last !== undefined && width(`${last} ${word}`) <= max) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

export function fit(text: string) {
  for (let size = 170; size >= 40; size -= 10) {
    const max = SAFE_WIDTH / size;
    const lines = wrap(text, max);
    if (lines.length <= MAX_LINES && lines.every((l) => width(l) <= max) && lines.length * size <= 340) {
      return { lines, size };
    }
  }
  // One unbroken run of letters: cut it into rows.
  const rows = [""];
  for (const c of text) {
    if (width(rows.at(-1)! + c) * 40 > SAFE_WIDTH) rows.push("");
    rows[rows.length - 1] += c;
  }
  return { lines: rows, size: 40 };
}

export function cardSvg(text: string, lang: string) {
  const { word, subtitle } = shared(text, lang);
  const { lines, size } = fit(word.toUpperCase());
  const top = 330 - ((lines.length - 1) * size) / 2;
  const line = (value: string, y: number, font: number, fill: string) =>
    `<text x="${WIDTH / 2}" y="${y}" text-anchor="middle" font-size="${font}" fill="${fill}">${escape(value)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" font-family="Inter" font-weight="900">
<rect width="${WIDTH}" height="${HEIGHT}" fill="#fff"/>
${line("En Señas", 104, 48, "#0f172a")}
${lines.map((value, i) => line(value, top + i * size + size * 0.36, size, "#1d4ed8")).join("\n")}
${line(subtitle, 562, 36, "#475569")}
</svg>`;
}
