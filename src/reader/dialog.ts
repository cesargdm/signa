import { localize, translator } from "../i18n";
import type { HandLandmarker } from "@mediapipe/tasks-vision";
import * as Voice from "expo-speech";
import { languages, type LanguageId } from "../languages";
import { drawHandOverlay, renderDebuggerPanel } from "./debugger";
import { analyzeHand, type Point3 } from "./features";
import type { Skeleton } from "../core/rig";
import { supportedWords, wordReader } from "./words";
import {
  analyzeAndRecognize,
  createMotionTracker,
  createSmoothSpeller,
  getTemplateLandmarks,
  supportedSymbols,
  type RecognizeMode,
} from "./recognize";

// Metro can't bundle MediaPipe's loader, so the page imports the copy in public/.
declare const window: Window & { vision(): Promise<typeof import("@mediapipe/tasks-vision")> };

export function setupReader(bind: Skeleton, language: () => LanguageId, use: (text: string) => void) {
  const dialog = document.querySelector<HTMLDialogElement>("#reader")!;
  const stage = dialog.querySelector<HTMLElement>(".reader-stage")!;
  const video = dialog.querySelector("video")!;
  const overlay = dialog.querySelector<HTMLCanvasElement>("#reader-overlay")!;
  const file = dialog.querySelector<HTMLInputElement>("#clip")!;
  const camera = dialog.querySelector<HTMLButtonElement>("#camera")!;
  const stop = dialog.querySelector<HTMLButtonElement>("#stop")!;
  const status = dialog.querySelector("output")!;
  const progressBar = dialog.querySelector<HTMLElement>("#hold-progress")!;
  const text = dialog.querySelector("textarea")!;
  const speak = dialog.querySelector<HTMLButtonElement>("#reader-speak")!;
  const auto = dialog.querySelector<HTMLInputElement>("#reader-auto")!;
  const voiceError = dialog.querySelector<HTMLElement>("#voice-error")!;
  const modeLetters = dialog.querySelector<HTMLButtonElement>("#mode-letters")!;
  const modeNumbers = dialog.querySelector<HTMLButtonElement>("#mode-numbers")!;
  const modeWords = dialog.querySelector<HTMLButtonElement>("#mode-words")!;
  const debugToggle = dialog.querySelector<HTMLButtonElement>("#debug-toggle")!;
  const mirrorToggle = dialog.querySelector<HTMLButtonElement>("#mirror-toggle")!;
  const debugPanel = dialog.querySelector<HTMLElement>("#reader-debugger")!;
  const debugSamples = dialog.querySelector<HTMLElement>("#debug-samples")!;

  let words: ReturnType<typeof wordReader> | undefined;
  let session = 0;
  let frame = 0;
  let seekTimer = 0;
  let detector: HandLandmarker | undefined;
  let url = "";
  let mode: RecognizeMode | "words" = "letters";
  let debugOpen = new URLSearchParams(location.search).has("debug");
  let mirror = true;
  let running = false;
  let activeSample = "";
  let resetLiveTracking: (() => void) | undefined;

  function syncCanvasSize(width: number, height: number) {
    const w = Math.max(240, Math.round(width));
    const h = Math.max(180, Math.round(height));
    if (overlay.width !== w || overlay.height !== h) {
      overlay.width = w;
      overlay.height = h;
    }
  }

  function syncMirror() {
    video.classList.toggle("mirrored", mirror);
    mirrorToggle.setAttribute("aria-pressed", String(mirror));
  }

  function runSamplePose(symbol: string) {
    if (mode === "words") return;
    activeSample = symbol;
    const lang = language();
    const pts = getTemplateLandmarks(lang, mode, symbol);
    if (!pts) return;
    stage.hidden = false;
    video.hidden = true;
    syncCanvasSize(480, 360);
    const t0 = performance.now();
    const result = analyzeAndRecognize(pts, false, lang, mode);
    const inferenceMs = performance.now() - t0;
    // Auto-fit simulated hand cleanly into the preview canvas while preserving exact aspect ratio
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const span = Math.max(maxX - minX, maxY - minY, 0.08);
    const aspect = overlay.width / overlay.height;
    const fitY = 0.72 / span;
    const fitX = fitY / aspect;
    const rawPts: Point3[] = pts.map((p) => ({
      x: 0.5 + (p.x - cx) * fitX,
      y: 0.52 + (p.y - cy) * fitY,
      z: p.z,
    }));
    const frameData = { rawLandmarks: rawPts, result, mirror: false, showLabels: true, inferenceMs };
    drawHandOverlay(overlay, frameData);
    renderDebuggerPanel(debugPanel, frameData);
    localize(debugPanel, language());
    status.textContent = result.label
      ? `${result.label} · ${result.confidence}% (${t("simulación")})`
      : `${symbol} · ${t("gesto con movimiento")}`;
    progressBar.style.width = `${result.confidence}%`;
    for (const btn of debugSamples.querySelectorAll<HTMLButtonElement>("button")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.symbol === symbol));
    }
  }

  const t = (es: string) => translator(language())(es);

  let pending = "";
  let speaking = 0;
  let voiceSession = 0;

  function syncVoice() {
    speak.textContent = t(speaking ? "Detener voz" : "Leer en voz alta");
    speak.disabled = !text.value.trim() || auto.disabled;
  }

  function cancelVoice() {
    pending = "";
    voiceSession++;
    if (speaking) void Voice.stop();
    speaking = 0;
    voiceError.hidden = true;
    syncVoice();
  }

  function readAloud(phrase: string) {
    pending = "";
    const value = phrase.trim();
    if (!value) return;
    if (value.length > Voice.maxSpeechInputLength) {
      voiceError.hidden = false;
      return;
    }
    const id = voiceSession;
    const done = () => {
      if (id !== voiceSession) return;
      speaking--;
      syncVoice();
    };
    speaking++;
    syncVoice();
    voiceError.hidden = true;
    Voice.speak(value, {
      language: languages[language()].locale,
      onDone: done,
      onStopped: done,
      onError: () => {
        if (id !== voiceSession) return;
        done();
        voiceError.hidden = false;
      },
    });
  }

  function append(value: string) {
    text.value += value;
    syncVoice();
    if (!auto.checked) return;
    pending += value;
    if (mode === "words" || value === " ") readAloud(pending.toLowerCase());
  }

  auto.onchange = text.oninput = cancelVoice;
  speak.onclick = () => speaking ? cancelVoice() : readAloud(text.value);

  function refreshHeaderAndSupport() {
    const lang = language();
    dialog.querySelector("h2")!.textContent = `${translator(lang)("Señas a texto y voz")} · ${lang.toUpperCase()}`;
    localize(dialog, lang);
    syncVoice();
    const syms = mode === "words" ? supportedWords(lang) : supportedSymbols(lang, mode);
    const symbols = dialog.querySelector<HTMLElement>("#supported")!;
    const vocabulary = dialog.querySelector<HTMLDetailsElement>("#word-list")!;
    symbols.parentElement!.hidden = mode === "words";
    vocabulary.hidden = mode !== "words";
    vocabulary.open = false;
    if (mode === "words") {
      vocabulary.querySelector("summary")!.textContent = `${t("Palabras")} (${syms.length})`;
      vocabulary.querySelector("p")!.textContent = syms.join(" · ");
    } else symbols.textContent = syms.join(" ");
    modeWords.setAttribute("aria-pressed", String(mode === "words"));
    dialog.querySelector<HTMLElement>("#word-hint")!.hidden = mode !== "words";
    dialog.querySelector<HTMLElement>(".hold-track")!.hidden = mode === "words";
    modeLetters.setAttribute("aria-pressed", String(mode === "letters"));
    modeNumbers.setAttribute("aria-pressed", String(mode === "numbers"));

    // Populate interactive debugger sample pills
    debugSamples.replaceChildren();
    if (mode === "words") return;
    for (const sym of syms) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dbg-pill";
      btn.dataset.symbol = sym;
      btn.textContent = sym;
      btn.setAttribute("aria-pressed", String(sym === activeSample));
      btn.onclick = () => {
        if (running) finish();
        runSamplePose(sym);
      };
      debugSamples.appendChild(btn);
    }
  }

  function syncDebugger() {
    debugPanel.hidden = !debugOpen || (mode === "words" && !running);
    debugToggle.setAttribute("aria-pressed", String(debugOpen));
    if (debugOpen && !running && mode !== "words") {
      const syms = supportedSymbols(language(), mode);
      const target = syms.includes(activeSample) ? activeSample : syms[0];
      if (target) runSamplePose(target);
    } else if (!running) {
      stage.hidden = true;
      overlay.getContext("2d")?.clearRect(0, 0, overlay.width, overlay.height);
    }
  }

  function appendWord(word: string) {
    if (word) append((text.value && !/\s$/.test(text.value) ? " " : "") + word);
  }

  function finish(message = "", flush = false) {
    if (flush && words) appendWord(words([], Infinity));
    words = undefined;
    if (flush) readAloud(pending.toLowerCase());
    else cancelVoice();
    session++;
    running = false;
    resetLiveTracking = undefined;
    cancelAnimationFrame(frame);
    clearTimeout(seekTimer);
    video.onseeked = null;
    if (video.srcObject instanceof MediaStream) video.srcObject.getTracks().forEach((track) => track.stop());
    video.onended = null;
    video.pause();
    video.srcObject = null;
    video.removeAttribute("src");
    video.load();
    if (url) URL.revokeObjectURL(url);
    url = "";
    detector?.close();
    detector = undefined;
    status.textContent = t(message);
    progressBar.style.width = "0%";
    stop.hidden = video.hidden = true;
    mirrorToggle.hidden = true;
    stage.hidden = !debugOpen || mode === "words";
    if (mode === "words") debugPanel.hidden = true;
    file.disabled = camera.disabled = false;
    if (!debugOpen) overlay.getContext("2d")?.clearRect(0, 0, overlay.width, overlay.height);
  }

  async function start(clip?: File) {
    cancelVoice();
    const id = ++session;
    running = true;
    activeSample = "";
    const selected = language();
    mirror = !clip;
    syncMirror();
    file.disabled = camera.disabled = true;
    stop.hidden = false;
    mirrorToggle.hidden = Boolean(clip);
    stage.hidden = false;
    stop.focus();
    status.textContent = t("Preparando el lector…");
    progressBar.style.width = "0%";

    try {
      const { HandLandmarker } = await window.vision();
      const model = await HandLandmarker.createFromOptions(
        { wasmLoaderPath: "/mediapipe/vision_wasm_internal.js", wasmBinaryPath: "/mediapipe/vision_wasm_internal.wasm" },
        {
          baseOptions: {
            modelAssetPath:
              "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
          },
          runningMode: "VIDEO",
          numHands: 2,
          minHandDetectionConfidence: 0.45,
          minHandPresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        },
      );
      if (id !== session) return model.close();
      detector = model;
      if (clip) {
        url = URL.createObjectURL(clip);
        video.src = url;
        video.playbackRate = 0.75;
      } else {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
        if (id !== session) return stream.getTracks().forEach((track) => track.stop());
        video.srcObject = stream;
        video.playbackRate = 1;
        stream.getVideoTracks()[0]!.onended = () => {
          if (id === session) finish();
        };
      }
      video.hidden = false;
      words = mode === "words" ? wordReader(bind, selected) : undefined;
      video.onended = () => {
        if (id === session) finish("Video terminado", true);
      };
      await video.play();
      if (id !== session) return;

      let detected = "";
      syncDebugger();
      const speller = createSmoothSpeller(350, selected);
      const motion = createMotionTracker(selected);
      resetLiveTracking = () => {
        speller.reset();
        motion.reset();
        words = mode === "words" ? wordReader(bind, selected) : undefined;
        detected = "";
        progressBar.style.width = "0%";
      };
      const stepThrough = clip && words && Number.isFinite(video.duration) && video.seekable.length > 0;
      let lastVideoMs = -1;
      let lastMpTs = 0;

      function read(time: number) {
        if (id !== session) return;
        if (video.readyState >= 2 && video.videoWidth > 0 && (lastVideoMs < 0 || Math.abs(time - lastVideoMs) >= 45)) {
          lastVideoMs = time;
          // MediaPipe VIDEO mode requires strictly increasing integer timestamps.
          const mpTs = Math.max(lastMpTs + 1, Math.round(stepThrough ? time : performance.now()));
          lastMpTs = mpTs;
          try {
            const t0 = performance.now();
            const result = model.detectForVideo(video, mpTs);
            const hand = result.landmarks[0];
            const aspect = video.videoHeight / video.videoWidth;
            const reportedLeft = result.handedness[0]?.[0]?.categoryName === "Left";
            const scale = (p: Point3) => ({ x: p.x, y: p.y * aspect, z: p.z });
            const pts = hand?.map(scale);
            const other = words && result.landmarks[1];
            const word = words?.(pts ?? [], time, other?.map(scale));
            const rec = pts && mode !== "words"
              ? analyzeAndRecognize(pts, reportedLeft, selected, mode)
              : { label: word ?? "", confidence: 0, candidates: [], analysis: pts && analyzeHand(pts), usedLeft: reportedLeft };
            const mot = mode === "letters" ? motion.push(pts ?? [], rec.analysis, time) : { letter: "", trail: [], moving: false };
            if (mot.letter) {
              rec.motion = mot.letter;
              rec.label = mot.letter;
              rec.confidence = 95;
            }
            const inferenceMs = performance.now() - t0;

            syncCanvasSize(video.videoWidth, video.videoHeight);
            const trailRaw = mot.trail.map((p) => ({ x: p.x, y: p.y / aspect, z: p.z }));
            const debugFrame = {
              rawLandmarks: hand,
              other,
              result: rec,
              reportedLeft,
              mirror,
              showLabels: debugOpen,
              trail: trailRaw,
              inferenceMs,
            };
            drawHandOverlay(overlay, debugFrame);
            if (debugOpen) {
              renderDebuggerPanel(debugPanel, debugFrame);
              localize(debugPanel, language());
            }

            if (mode === "words") {
              if (word) {
                appendWord(word);
                detected = word + " · " + t("Baja la mano");
              }
              if (!hand) detected = word ?? "";
              status.textContent = detected || t(hand ? "Haz una seña" : "Muestra una mano");
              return;
            }
            const step = speller.step(rec.label, Boolean(hand), time, mot.letter, mot.moving);
            progressBar.style.width = `${Math.round(step.progress * 100)}%`;
            if (rec.label) {
              status.textContent = `${rec.label} · ${rec.confidence}%`;
            } else if (hand) {
              const hint = rec.candidates[0];
              status.textContent = hint && hint.confidence >= 35 ? `${language() === "asl" ? "" : "¿"}${hint.label}? (${hint.confidence}%)` : t("Ajusta la mano");
            } else {
              status.textContent = t("Muestra una mano");
            }
            if (step.commit) append(step.commit);
          } catch {
            return finish("No se pudo leer el video.");
          }
        }
      }

      function live() {
        if (id !== session) return;
        frame = requestAnimationFrame(live);
        read(video.currentTime * 1000);
      }

      if (!stepThrough) return live();

      // The same clip must reach the tracker on the same frames regardless of display refresh or inference speed.
      video.pause();
      const interval = 62;
      let sample = 5;
      let started = 0;
      function seek() {
        if (id !== session) return;
        started = performance.now();
        video.currentTime = sample / 1000;
      }
      video.onseeked = () => {
        if (id !== session) return;
        read(sample);
        if (id !== session) return;
        sample += interval;
        if (sample >= video.duration * 1000) return finish("Video terminado", true);
        seekTimer = window.setTimeout(seek, interval / video.playbackRate - (performance.now() - started));
      };
      seek();
    } catch {
      if (id === session) {
        finish(
          !detector
            ? "No se pudo cargar el lector. Revisa tu conexión."
            : clip
              ? "No se pudo abrir el video."
              : "No se pudo abrir la cámara. Revisa los permisos.",
        );
      }
    }
  }

  function selectMode(next: typeof mode) {
    cancelVoice();
    mode = next;
    activeSample = "";
    resetLiveTracking?.();
    status.textContent = "";
    refreshHeaderAndSupport();
    syncDebugger();
  }
  modeLetters.onclick = () => selectMode("letters");
  modeNumbers.onclick = () => selectMode("numbers");
  modeWords.onclick = () => selectMode("words");
  debugToggle.onclick = () => {
    debugOpen = !debugOpen;
    syncDebugger();
  };
  mirrorToggle.onclick = () => {
    mirror = !mirror;
    syncMirror();
  };

  file.onchange = () => {
    const clip = file.files?.[0];
    file.value = "";
    if (clip) void start(clip);
  };
  camera.onclick = () => start();
  stop.onclick = () => finish("", Boolean(video.srcObject));
  video.onerror = () => {
    if (video.hasAttribute("src")) finish("No se pudo abrir el video.");
  };
  dialog.onclose = () => finish();
  window.addEventListener("pagehide", () => finish());
  dialog.querySelector<HTMLButtonElement>("#reader-space")!.onclick = () => {
    append(" ");
  };
  dialog.querySelector<HTMLButtonElement>("#reader-back")!.onclick = () => {
    text.value = text.value.slice(0, -1);
    cancelVoice();
  };
  dialog.querySelector<HTMLButtonElement>("#reader-clear")!.onclick = () => {
    text.value = "";
    resetLiveTracking?.();
    cancelVoice();
  };
  dialog.querySelector<HTMLButtonElement>("#use-text")!.onclick = () => {
    cancelVoice();
    if (text.value.trim()) use(text.value.trim());
    dialog.close();
  };

  return () => {
    auto.checked = false;
    auto.disabled = !window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined";
    refreshHeaderAndSupport();
    voiceError.hidden = !auto.disabled;
    camera.hidden = !navigator.mediaDevices?.getUserMedia;
    syncDebugger();
    dialog.showModal();
  };
}
