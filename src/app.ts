import { signStates, timeline, duration, type Step } from "./core/timeline";
import { translate } from "./core/translate";
import { languages, type LanguageId } from "./languages";
import { sampleFigure } from "./render/figure";
import { createSignerScene, VIEWS, type View } from "./render/scene";

const $ = <E extends Element>(selector: string) => document.querySelector<E>(selector)!;
const canvas = $<HTMLCanvasElement>("#stage");
const now = $<HTMLElement>("#now");
const select = $<HTMLSelectElement>("#language");
const input = $<HTMLInputElement>("#text");
const speed = $<HTMLInputElement>("#speed");
const keys = $<HTMLElement>("#keys");
const closeUp = $<HTMLInputElement>("#close");
const view = $<HTMLSelectElement>("#view");

const params = new URLSearchParams(location.search);
for (const { id, name } of Object.values(languages)) select.add(new Option(name, id));
select.value = params.get("lang") === "asl" ? "asl" : "lsm";
const language = () => languages[select.value as LanguageId];

closeUp.checked = params.has("close");

const scene = await createSignerScene(canvas);

const asked = params.get("view");
if (asked && asked in VIEWS) view.value = asked;
const look = () => scene.look(view.value as View);
view.onchange = look;
canvas.ondblclick = look;
look();

let steps: Step[] = [];
let time = 0;

function say(text: string) {
  steps = timeline(scene.bind, translate(text, language()));
  time = 0;
}

function renderKeys() {
  const { letters, words } = language();
  const numbers = Object.keys(words).filter((w) => /^\d+$/.test(w));
  const spelled = new Set(Object.values(words).filter((s) => !/^\d+$/.test(s.gloss)).map((s) => s.gloss));
  keys.replaceChildren(
    ...[...Object.keys(letters).sort((a, b) => a.localeCompare(b, "es")), ...numbers, ...spelled].map((key) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = key.toUpperCase();
      button.onclick = () => say(key);
      return button;
    }),
  );
}

/** ?sheet renders every sign's first and last frame side by side, for review. */
function renderSheet() {
  const { letters, words } = language();
  const signs = new Set([...Object.values(letters), ...Object.values(words)]);
  const sheet = document.createElement("div");
  sheet.id = "sheet";
  document.body.replaceChildren(sheet, canvas);
  canvas.style.width = "300px";
  for (const sign of signs) {
    const states = signStates(scene.bind, sign);
    // Letters and numbers are about the handshape; words are about where the hands go.
    scene.render(states[0]!, sign.gloss.length <= 2);
    const figure = document.createElement("figure");
    figure.innerHTML = `<img src="${canvas.toDataURL()}" alt="${sign.gloss}"><figcaption>${sign.gloss}${states.length > 1 ? " ↝" : ""}</figcaption>`;
    sheet.append(figure);
  }
  canvas.remove();
}

if (params.has("sheet")) renderSheet();
else {
  select.onchange = () => {
    renderKeys();
    say(input.value || "a");
  };
  $<HTMLFormElement>("#say").onsubmit = (event) => {
    event.preventDefault();
    say(input.value);
  };
  renderKeys();
  say(params.get("text") ?? "hola");

  let last = performance.now();
  requestAnimationFrame(function frame(at) {
    time += Math.max(0, at - last) * Number(speed.value);
    last = at;
    const current = sampleFigure(steps, Math.min(time, duration(steps)));
    if (current) {
      scene.render(current.state, closeUp.checked);
      if (now.textContent !== current.label) now.textContent = current.label;
    }
    requestAnimationFrame(frame);
  });
}
