import { setupReader } from "./reader/dialog";
import { signStates, timeline, duration, type Step } from "./core/timeline";
import { translate } from "./core/translate";
import { canListen, listen } from "./speech";
import { languages, type LanguageId } from "./languages";
import { groups } from "./languages/words";
import { clearBody, sampleFigure } from "./render/figure";
import { createSignerScene, VIEWS, type View } from "./render/scene";

const $ = <E extends Element>(selector: string) => document.querySelector<E>(selector)!;
const canvas = $<HTMLCanvasElement>("#stage");
const now = $<HTMLElement>("#now");
const form = $<HTMLFormElement>("#say");
const list = $<HTMLOListElement>("#words");
const dictionary = $<HTMLElement>("#dictionary");
const input = $<HTMLInputElement>("#text");
const speed = $<HTMLInputElement>("#speed");
const keys = $<HTMLElement>("#keys");
const closeUp = $<HTMLInputElement>("#close");
const face = $<HTMLSelectElement>("#face");
const view = $<HTMLSelectElement>("#view");
const mic = $<HTMLButtonElement>("#mic");
const heard = $<HTMLElement>("#heard");
const debug = $<HTMLElement>("#debug");
const listening = $<HTMLElement>("#listening");

const params = new URLSearchParams(location.search);
const radios = [...document.querySelectorAll<HTMLInputElement>('input[name="language"]')];
const chosen = () => radios.find((radio) => radio.checked)!.value as LanguageId;
for (const radio of radios) radio.checked = radio.value === (params.get("lang") === "asl" ? "asl" : "lsm");
const language = () => languages[chosen()];

closeUp.checked = params.has("close");

const scene = await createSignerScene(canvas, params.has("sheet"));

if (params.get("face") === "female") face.value = "female";
face.onchange = () => scene.setFace(face.value);
scene.setFace(face.value);

const asked = params.get("view");
if (asked && asked in VIEWS) view.value = asked;
const look = () => scene.look(view.value as View);
view.onchange = look;
canvas.ondblclick = look;
look();

let steps: Step[] = [];
let time = 0;

/** The words as typed or heard, matching the timeline's word numbers. */
const split = (text: string) => text.normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? [];

function showWords(words: string[]) {
  list.append(...words.map((word) => Object.assign(document.createElement("li"), { textContent: word })));
}

function say(text: string) {
  steps = timeline(scene.bind, translate(text, language()));
  time = 0;
  list.replaceChildren();
  showWords(split(text));
}

/** Signing is slower than speech, so new phrases wait their turn. */
function queue(text: string) {
  const next = timeline(scene.bind, translate(text, language()));
  if (!next.length) return;
  if (time >= duration(steps)) {
    steps = steps.slice(-1).map((step) => ({ ...step, word: -1 }));
    time = duration(steps);
    list.replaceChildren();
  }
  const offset = list.children.length;
  steps.push(...next.map((step) => ({ ...step, word: step.word + offset })));
  showWords(split(text));
}

let stopListening: (() => void) | undefined;

function setListening(stop?: () => void) {
  stopListening = stop;
  mic.setAttribute("aria-label", stop ? "Detener" : "Hablar");
  $<HTMLElement>("#listening").hidden = !stop;
  mic.setAttribute("aria-pressed", String(Boolean(stop)));
}

mic.onclick = () => {
  if (stopListening) return stopListening();
  heard.textContent = "";
  setListening(
    listen(chosen() === "asl" ? "en-US" : "es-MX", {
      heard(text, final) {
        heard.textContent = text;
        if (final) queue(text);
      },
      status(status) {
        listening.textContent = {
          connecting: "Conectando…",
          ready: "Escuchando",
          speech: "Oigo tu voz…",
          downloading: "Descargando el dictado…",
        }[status];
      },
      // ?debug shows what the browser's recognizer reports.
      log: params.has("debug") ? (line) => (debug.textContent += `${(performance.now() / 1000).toFixed(1)} ${line}\n`) : undefined,
      stopped(error) {
        setListening();
        heard.textContent = !error
          ? ""
          : error === "tap"
            ? "Toca el micrófono otra vez para activar el dictado."
            : error === "not-allowed"
              ? "Permite el micrófono para hablar."
              : error === "network"
                ? "No se pudo dictar. Revisa tu conexión o prueba en Chrome o Safari."
                : error === "deaf"
                  ? "Este navegador te oye pero no escribe nada. Prueba en Chrome o Safari."
                  : error === "aborted"
                    ? "El dictado se cierra solo. Cierra otras pestañas que usen el micrófono o prueba en Chrome o Safari."
                    : "No se pudo usar el micrófono.";
      },
    }),
  );
};
mic.hidden = $<HTMLElement>("#privacy").hidden = !canListen();

function renderKeys() {
  const { letters, words } = language();
  const numbers = Object.keys(words).filter((w) => /^\d+$/.test(w));
  const spelled = new Set(Object.values(words).filter((s) => !/^\d+$/.test(s.gloss)).map((s) => s.gloss));
  const groups = [
    ["Palabras", [...spelled].sort((a, b) => a.localeCompare(b, "es"))],
    ["Números", numbers],
    ["Letras", Object.keys(letters).sort((a, b) => a.localeCompare(b, "es"))],
  ] as const;
  keys.replaceChildren(
    ...groups.flatMap(([title, names]) => {
      if (!names.length) return [];
      const group = document.createElement("div");
      group.append(
        ...names.map((key) => {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = key.toUpperCase();
          button.onclick = () => {
            say(key);
            if (dictionary.matches(":popover-open")) dictionary.hidePopover();
          };
          return button;
        }),
      );
      return [Object.assign(document.createElement("h3"), { textContent: title }), group];
    }),
  );
}

/** ?sheet renders every sign's first frame side by side, for review. */
function renderSheet() {
  const { letters, words } = language();
  // ?sheet&only=food reviews one group of words.
  const only = groups[params.get("only") as keyof typeof groups];
  const signs = new Set(only ?? [...Object.values(letters), ...Object.values(words)]);
  const sheet = document.createElement("div");
  sheet.id = "sheet";
  document.body.replaceChildren(sheet, canvas);
  canvas.style.width = "300px";
  for (const sign of signs) {
    const states = signStates(scene.bind, sign);
    // Letters and numbers are about the handshape; words are about where the hands go.
    scene.render(clearBody(states[0]!), /^(.|\d+)$/u.test(sign.gloss));
    const figure = document.createElement("figure");
    figure.innerHTML = `<img src="${canvas.toDataURL()}" alt="${sign.gloss}"><figcaption>${sign.gloss}${states.length > 1 ? " ↝" : ""}</figcaption>`;
    sheet.append(figure);
  }
  canvas.remove();
}

if (params.has("sheet")) renderSheet();
else {
  for (const radio of radios) {
    radio.onchange = () => {
      stopListening?.();
      renderKeys();
      say(input.value || "a");
    };
  }
  const reader = $<HTMLDialogElement>("#reader");
  const openReader = setupReader(chosen, (value) => {
    input.value = value;
    say(value);
  });
  $<HTMLButtonElement>("#read-signs").onclick = () => {
    stopListening?.();
    openReader();
  };
  speed.oninput = () => ($<HTMLOutputElement>("#rate").value = `${speed.value}×`);
  form.onsubmit = (event) => {
    event.preventDefault();
    say(input.value);
  };
  renderKeys();
  say(params.get("text") ?? "hola");

  let last = performance.now();
  requestAnimationFrame(function frame(at) {
    if (reader.open) {
      last = at;
      requestAnimationFrame(frame);
      return;
    }
    time += Math.max(0, at - last) * Number(speed.value);
    last = at;
    const current = sampleFigure(steps, Math.min(time, duration(steps)));
    if (current) {
      scene.render(current.state, closeUp.checked);
      if (now.textContent !== current.label) now.textContent = current.label;
      const active = list.children[current.word];
      if (active && !active.hasAttribute("aria-current")) {
        list.querySelector("[aria-current]")?.removeAttribute("aria-current");
        active.setAttribute("aria-current", "true");
        list.scrollTo({ left: (active as HTMLElement).offsetLeft - list.offsetLeft - list.clientWidth / 2, behavior: "smooth" });
      }
    }
    requestAnimationFrame(frame);
  });
}
