import type { HandLandmarker } from "@mediapipe/tasks-vision";
import type { Skeleton } from "../core/rig";
import type { LanguageId } from "../languages";
import poses from "./poses.json";
import { recognize, spelling } from "./recognize";
import { wordReader, wordSigns } from "./words";

// Metro can't bundle MediaPipe's loader, so the page imports the copy in public/.
declare const window: Window & { vision(): Promise<typeof import("@mediapipe/tasks-vision")> };

export function setupReader(bind: Skeleton, language: () => LanguageId, use: (text: string) => void) {
  const dialog = document.querySelector<HTMLDialogElement>("#reader")!;
  const mode = dialog.querySelector<HTMLSelectElement>("#mode")!;
  const video = dialog.querySelector("video")!;
  const file = dialog.querySelector<HTMLInputElement>("#clip")!;
  const camera = dialog.querySelector<HTMLButtonElement>("#camera")!;
  const stop = dialog.querySelector<HTMLButtonElement>("#stop")!;
  const status = dialog.querySelector("output")!;
  const text = dialog.querySelector("textarea")!;
  let session = 0;
  let frame = 0;
  let detector: HandLandmarker | undefined;
  let url = "";

  function finish(message = "") {
    session++;
    cancelAnimationFrame(frame);
    if (video.srcObject instanceof MediaStream) video.srcObject.getTracks().forEach(track => track.stop());
    video.onended = null;
    video.pause();
    video.srcObject = null;
    video.removeAttribute("src");
    video.load();
    if (url) URL.revokeObjectURL(url);
    url = "";
    detector?.close();
    detector = undefined;
    status.textContent = message;
    stop.hidden = video.hidden = true;
    mode.disabled = file.disabled = camera.disabled = false;
  }

  async function start(clip?: File) {
    const id = ++session;
    const selected = language();
    mode.disabled = file.disabled = camera.disabled = true;
    stop.hidden = false;
    stop.focus();
    status.textContent = "Preparando el lector…";
    try {
      const { HandLandmarker } = await window.vision();
      const model = await HandLandmarker.createFromOptions(
        { wasmLoaderPath: "/mediapipe/vision_wasm_internal.js", wasmBinaryPath: "/mediapipe/vision_wasm_internal.wasm" },
        { baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task" } },
      );
      if (id !== session) return model.close();
      detector = model;
      if (clip) {
        url = URL.createObjectURL(clip);
        video.src = url;
        video.playbackRate = 0.75;
      } else {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
        if (id !== session) return stream.getTracks().forEach(track => track.stop());
        video.srcObject = stream;
        video.playbackRate = 1;
        stream.getVideoTracks()[0]!.onended = () => { if (id === session) finish(); };
      }
      video.hidden = false;
      video.onended = () => { if (id === session) finish("Video terminado"); };
      await video.play();
      if (id !== session) return;
      const words = mode.value === "words" ? wordReader(bind, selected) : undefined;
      const append = spelling();
      let detected = "";
      let last = -1;
      function read() {
        if (id !== session) return;
        const time = video.currentTime * 1000;
        if (video.readyState >= 2 && (last < 0 || time - last >= (words ? 55 : 90))) {
          last = time;
          try {
            const result = model.detect(video);
            const hand = result.landmarks[0];
            const points = hand?.map(p => ({ x: p.x, y: p.y * video.videoHeight / video.videoWidth, z: p.z })) ?? [];
            const left = result.handedness[0]?.[0]?.categoryName === "Left";
            if (words) {
              const word = words(points, left, time);
              if (word) {
                text.value += (text.value && !/\s$/.test(text.value) ? " " : "") + word;
                detected = word + " · Baja la mano";
              }
              if (!hand) detected = "";
              status.textContent = detected || (hand ? "Haz una seña" : "Muestra una mano");
            } else {
              const letter = recognize(points, left, selected);
              status.textContent = letter || (hand ? "Mantén la letra" : "Muestra una mano");
              const add = append(letter, time);
              if (add) text.value += add;
            }
          } catch {
            return finish("No se pudo leer el video.");
          }
        }
        frame = requestAnimationFrame(read);
      }
      read();
    } catch {
      if (id === session) finish(!detector ? "No se pudo cargar el lector. Revisa tu conexión." :
        clip ? "No se pudo abrir el video." : "No se pudo abrir la cámara. Revisa los permisos.");
    }
  }

  file.onchange = () => {
    const clip = file.files?.[0];
    file.value = "";
    if (clip) void start(clip);
  };
  camera.onclick = () => start();
  stop.onclick = () => finish();
  video.onerror = () => { if (video.hasAttribute("src")) finish("No se pudo abrir el video."); };
  dialog.onclose = () => finish();
  window.addEventListener("pagehide", () => finish());
  dialog.querySelector<HTMLButtonElement>("#use-text")!.onclick = () => {
    if (text.value.trim()) use(text.value.trim());
    dialog.close();
  };
  function showMode() {
    const words = mode.value === "words";
    dialog.querySelector("#instructions")!.textContent = words
      ? "Haz una seña a la vez. Retira la mano de la cámara entre palabras."
      : "Mantén cada letra medio segundo y baja la mano para repetirla.";
    dialog.querySelector("#supported")!.textContent = words
      ? wordSigns(language()).map(sign => sign.gloss).join(" · ")
      : Object.keys(poses[language()]).sort().join(" ");
    status.textContent = "";
  }
  mode.onchange = showMode;
  return () => {
    dialog.querySelector("h2")!.textContent = "Señas a texto · " + language().toUpperCase();
    showMode();
    camera.hidden = !navigator.mediaDevices?.getUserMedia;
    dialog.showModal();
  };
}
