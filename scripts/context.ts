import { features, readings } from "../src/core/morphology";

// UD Spanish AnCora 2.18 (CC BY 4.0). Only the learned coefficients ship.
const root = "https://raw.githubusercontent.com/UniversalDependencies/UD_Spanish-AnCora/r2.18";
async function examples(split: "train" | "test") {
  const file = Bun.file(`.tmp/${split}.conllu`);
  if (!(await file.exists())) {
    const response = await fetch(`${root}/es_ancora-ud-${split}.conllu`);
    if (!response.ok) throw new Error(response.statusText);
    await Bun.write(file, response);
  }
  const result: { keys: string[]; label: number }[] = [];
  for (const sentence of (await file.text()).split("\n\n")) {
    const rows = sentence
      .split("\n")
      .filter((line) => /^\d+\t/.test(line))
      .map((line) => line.split("\t"));
    const words = rows.map((row) => row[1]!.toLowerCase());
    rows.forEach((row, i) => {
      if (!readings(words[i]!).some((v) => v.tense !== "gerund" && v.tense !== "participle")) return;
      result.push({ keys: features(words, i), label: Number(row[5]!.includes("VerbForm=Fin")) });
    });
  }
  return result;
}

const train = await examples("train");
const counts = new Map<string, number>();
for (const { keys } of train) for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
const weights = new Map([...counts].filter(([, count]) => count >= 8).map(([key]) => [key, 0]));
const score = (keys: string[]) => keys.reduce((sum, key) => sum + (weights.get(key) ?? 0), 0);
for (let epoch = 1; epoch <= 10; epoch++) {
  for (const { keys, label } of train) {
    const error = label - 1 / (1 + Math.exp(-score(keys)));
    for (const key of keys)
      if (weights.has(key)) weights.set(key, weights.get(key)! + (0.15 * error) / Math.sqrt(epoch));
  }
}

for (const [key, w] of weights) weights.set(key, Math.round(w * 100));
const test = await examples("test");
const hits = test.filter(({ keys, label }) => Number(score(keys) > 0) === label).length;
console.log({ trained: train.length, hits, tested: test.length, weights: weights.size });
if (hits / test.length < 0.9) throw new Error("Verb classification regressed");
await Bun.write("src/languages/context.json", JSON.stringify(Object.fromEntries(weights)) + "\n");
