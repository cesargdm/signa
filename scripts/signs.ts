/** What the Worker needs to write each sign's page, taken from the same data the app plays. */
import type { HandPose, Sign } from "../src/core/types";
import { translator } from "../src/i18n";
import { languages, type LanguageId } from "../src/languages";
import { buildLexicalTree, type LexicalNode } from "../src/taxonomy";
import type { Signs } from "../worker/pages";

const FINGERS = ["index", "middle", "ring", "pinky"] as const;
const extended = ({ shape }: HandPose) => FINGERS.filter((f) => shape[f].mcp < 45 && shape[f].pip < 45);

export function signs() {
  const out = {} as Signs;
  for (const lang of Object.keys(languages) as LanguageId[]) {
    const { words } = languages[lang];
    const names = new Map<Sign, string[]>();
    for (const [name, sign] of Object.entries(words)) names.set(sign, [...(names.get(sign) ?? []), name]);
    const t = translator(lang);
    const entry: Signs[LanguageId] = { groups: [], signs: {} };
    const walk = (node: LexicalNode, trail: string[]) => {
      const list: string[] = [];
      for (const { say } of node.items) {
        const found = typeof say === "string" ? undefined : names.get(say);
        if (typeof say === "string" || !found) continue;
        const [name, ...also] = found as [string, ...string[]];
        const [frame] = say.frames;
        entry.signs[name] = {
          gloss: say.gloss,
          group: entry.groups.length,
          also: also.slice(0, 12),
          two: !!frame.other,
          place: frame.at?.place ?? "space",
          palm: [frame.palm].flat(),
          fingers: extended(frame),
          moves: say.frames.length > 1,
        };
        list.push(name);
      }
      if (list.length) entry.groups.push({ title: trail.join(" · "), words: list });
      for (const child of node.children) walk(child, [...trail, t(child.title)]);
    };
    walk(buildLexicalTree(lang), []);
    out[lang] = entry;
  }
  return out;
}
