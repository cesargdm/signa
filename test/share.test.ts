import { wordPath } from "../src/share";
import { sitemap } from "../worker/sitemap";
import { expect, test } from "bun:test";
import { cardSvg, fit, width } from "../worker/card";
import { withCard } from "../worker/meta";

test("a shared word gets its own social card", async () => {
  const page = new Response(await Bun.file("public/index.html").text(), { headers: { "Content-Type": "text/html" } });
  const html = await withCard(page, 'agua"<b>', "lsm").text();
  expect(html).toContain("card.png?lang=lsm&text=agua%22%3Cb%3E");
  expect(html).not.toContain('agua"<b>');
  expect(html).not.toContain("/og.png");
  expect(cardSvg("<script>", "asl")).not.toContain("<script>");
  expect(cardSvg("a\u0001b\nc", "asl")).not.toContain("\u0001");
});

test("any text stays inside the safe column", () => {
  for (const text of [
    "SÍ",
    "BUENOS DÍAS A TODOS",
    "M".repeat(60),
    "WWWWW",
    "UNA FRASE BASTANTE LARGA QUE ALGUIEN ESCRIBIÓ COMPLETA AQUÍ",
  ]) {
    const { lines, size } = fit(text);
    expect(lines.length).toBeLessThanOrEqual(5);
    // Nothing is dropped.
    expect(lines.join("").replaceAll(" ", "")).toBe(text.replaceAll(" ", ""));
    for (const line of lines) expect(width(line) * size).toBeLessThanOrEqual(580);
  }
});

test("a sign has its own address and sitemap entry", () => {
  expect(wordPath("/lsm/por%20favor")).toEqual({ lang: "lsm", word: "por favor" });
  expect(wordPath("/lsm/%E0%A4")).toBeUndefined();
  expect(wordPath("/card.png")).toBeUndefined();
  expect(sitemap({ lsm: ["a&b"], asl: [] })).toContain("<loc>https://signa.cesargdm.com/lsm/a%26b</loc>");
});
