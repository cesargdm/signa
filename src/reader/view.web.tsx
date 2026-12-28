import { createElement, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import type { HandLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";
import { bodyFrameFromPose, smoothBodyFrame, type BodyLandmarks } from "../core/cues";
import type { Skeleton } from "../core/rig";
import { localize, translator } from "../i18n";
import { languages, type LanguageId } from "../languages";
import { maxSpeechInputLength, speakOwned, stopOwned } from "../voice";
import { drawHandOverlay, renderDebuggerPanel } from "./debugger";
import type { Point3 } from "./features";
import { analyzeAndRecognize, getTemplateLandmarks } from "./recognize";
import {
  createTranscriptSpeech,
  createUnifiedReader,
  scopeSymbols,
  type CommitEvent,
  type ReaderScope,
} from "./unified";
import { signForGloss } from "./words";
import type { SignReaderProps } from "./view";

declare const window: Window & { vision(): Promise<typeof import("@mediapipe/tasks-vision")> };

type TranscriptEvent = CommitEvent | "flush";

const SCOPES: readonly [ReaderScope, string][] = [
  ["all", "Todo"],
  ["words", "Palabras"],
  ["letters", "Letras"],
  ["numbers", "Números"],
];

export function SignReaderView({ bind, lang, topOffset, onUseText }: SignReaderProps) {
  const t = translator(lang);
  const canSpeak =
    typeof window !== "undefined" && Boolean(window.speechSynthesis) && typeof SpeechSynthesisUtterance !== "undefined";
  const hasCamera = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

  const [scope, setScope] = useState<ReaderScope>("all");
  const [autoSpeak, setAutoSpeak] = useState<boolean>(() => {
    if (!canSpeak) return false;
    try {
      const saved = JSON.parse(localStorage.getItem("ensenas-reader") || "{}");
      return typeof saved.autoSpeak === "boolean" ? saved.autoSpeak : true;
    } catch {
      return true;
    }
  });
  const [mirror, setMirror] = useState(true);
  const [debugOpen, setDebugOpen] = useState(() => new URLSearchParams(location.search).has("debug"));
  const [running, setRunning] = useState(false);
  const [isLiveCamera, setIsLiveCamera] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [progress, setProgress] = useState(0);
  const [choices, setChoices] = useState<string[]>([]);
  const pending = useRef<(TranscriptEvent | string[])[]>([]);
  const [transcript, setTranscript] = useState("");
  const [speakingCount, setSpeakingCount] = useState(0);
  const [voiceError, setVoiceError] = useState(false);
  const [activeSample, setActiveSample] = useState("");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const debugPanelRef = useRef<HTMLElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const sessionRef = useRef(0);
  const frameRef = useRef(0);
  const seekTimerRef = useRef(0);
  const detectorRef = useRef<HandLandmarker | undefined>(undefined);
  const poseDetectorRef = useRef<PoseLandmarker | undefined>(undefined);
  const bodyRef = useRef<BodyLandmarks | undefined>(undefined);
  const urlRef = useRef("");
  const readerRef = useRef<ReturnType<typeof createUnifiedReader> | undefined>(undefined);
  const speechStateRef = useRef(createTranscriptSpeech());
  const voiceSessionRef = useRef(0);
  const sessionNoticeRef = useRef("");
  const recognized = useRef<CommitEvent[] | undefined>([]);
  const transcriptRef = useRef(transcript);
  transcriptRef.current = transcript;

  const liveRef = useRef({ lang, scope, autoSpeak, mirror, debugOpen, bind });
  liveRef.current = { lang, scope, autoSpeak, mirror, debugOpen, bind };

  const supported = useMemo(() => scopeSymbols(lang, scope), [lang, scope]);

  useEffect(() => {
    try {
      localStorage.setItem("ensenas-reader", JSON.stringify({ autoSpeak }));
    } catch {
      // Storage can be blocked; keep in-memory state.
    }
  }, [autoSpeak]);

  const cancelVoice = useCallback(() => {
    speechStateRef.current.reset();
    voiceSessionRef.current++;
    stopOwned("reader");
    setSpeakingCount(0);
    setVoiceError(false);
  }, []);

  const editTranscript = (value: string) => {
    recognized.current = value ? undefined : [];
    transcriptRef.current = value;
    setTranscript(value);
    cancelVoice();
  };

  const readAloud = useCallback(
    (phrase: string) => {
      const value = phrase.trim();
      if (!value || !canSpeak) return;
      if (value.length > maxSpeechInputLength) {
        setVoiceError(true);
        return;
      }
      const id = voiceSessionRef.current;
      const done = () => {
        if (id !== voiceSessionRef.current) return;
        setSpeakingCount((n) => Math.max(0, n - 1));
      };
      setSpeakingCount((n) => n + 1);
      setVoiceError(false);
      speakOwned("reader", value, {
        language: languages[liveRef.current.lang].locale,
        onDone: done,
        onStopped: done,
        onError: () => {
          if (id !== voiceSessionRef.current) return;
          done();
          setVoiceError(true);
        },
      });
    },
    [canSpeak],
  );

  const append = useCallback(
    (event: TranscriptEvent) => {
      if (event === "flush") {
        const spoken = speechStateRef.current.flush(liveRef.current.autoSpeak);
        if (spoken) readAloud(spoken);
        return;
      }
      if (event.kind !== "space") recognized.current?.push(event);
      const { nextText, speak } = speechStateRef.current.apply(transcriptRef.current, event, liveRef.current.autoSpeak);
      transcriptRef.current = nextText;
      setTranscript(nextText);
      if (speak) readAloud(speak);
    },
    [readAloud],
  );

  const handleCommit = useCallback(
    (event: TranscriptEvent | string[]) => {
      if (!pending.current.length && !Array.isArray(event)) return append(event);
      if (!pending.current.length && Array.isArray(event)) setChoices(event);
      pending.current.push(event);
    },
    [append],
  );

  const choose = (text: string) => {
    if (text) append({ kind: "word", text });
    pending.current.shift();
    while (pending.current.length) {
      const next = pending.current[0]!;
      if (Array.isArray(next)) return setChoices(next);
      append(next);
      pending.current.shift();
    }
    setChoices([]);
  };

  const syncCanvasSize = (width: number, height: number) => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    const w = Math.max(240, Math.round(width));
    const h = Math.max(180, Math.round(height));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };

  const stopSession = useCallback(
    (message = "", flush = false) => {
      if (flush && readerRef.current) {
        const tail = readerRef.current.flush(Infinity);
        if (tail) handleCommit(tail);
      }
      readerRef.current = undefined;
      if (flush) handleCommit("flush");
      else cancelVoice();
      sessionRef.current++;
      setRunning(false);
      setIsLiveCamera(false);
      cancelAnimationFrame(frameRef.current);
      window.clearTimeout(seekTimerRef.current);
      const video = videoRef.current;
      if (video) {
        video.onseeked = null;
        video.onended = null;
        if (video.srcObject instanceof MediaStream) {
          video.srcObject.getTracks().forEach((track) => track.stop());
        }
        video.pause();
        video.srcObject = null;
        video.removeAttribute("src");
        video.load();
      }
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = "";
      }
      detectorRef.current?.close();
      detectorRef.current = undefined;
      poseDetectorRef.current?.close();
      poseDetectorRef.current = undefined;
      bodyRef.current = undefined;
      sessionNoticeRef.current = message;
      setStatusText(message ? translator(liveRef.current.lang)(message) : "");
      setProgress(0);
      if (!liveRef.current.debugOpen && overlayRef.current) {
        overlayRef.current.getContext("2d")?.clearRect(0, 0, overlayRef.current.width, overlayRef.current.height);
      }
    },
    [cancelVoice, handleCommit],
  );

  const runSamplePose = useCallback((symbol: string, preserveNotice = false) => {
    const { lang: curLang, scope: curScope } = liveRef.current;
    if (curScope === "words") return;
    const mode = curScope === "all" ? "unified" : curScope;
    const pts = getTemplateLandmarks(curLang, mode, symbol);
    const canvas = overlayRef.current;
    const panel = debugPanelRef.current;
    if (!pts || !canvas) return;

    if (!preserveNotice) sessionNoticeRef.current = "";
    setActiveSample(symbol);
    const compact = typeof window !== "undefined" && window.innerWidth <= 640;
    syncCanvasSize(compact ? 480 : 640, compact ? 640 : 480);
    const t0 = performance.now();
    const result = analyzeAndRecognize(pts, false, curLang, mode);
    const inferenceMs = performance.now() - t0;

    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const span = Math.max(maxX - minX, maxY - minY, 0.08);
    const aspect = canvas.width / canvas.height;
    const fitY = (compact ? 0.24 : 0.6) / span;
    const fitX = fitY / aspect;
    const centerY = compact ? 0.33 : 0.48;
    const rawPts: Point3[] = pts.map((p) => ({
      x: 0.5 + (p.x - cx) * fitX,
      y: centerY + (p.y - cy) * fitY,
      z: p.z,
    }));

    const frameData = { rawLandmarks: rawPts, result, mirror: false, showLabels: true, inferenceMs };
    drawHandOverlay(canvas, frameData);
    if (panel) {
      renderDebuggerPanel(panel, frameData, curLang);
      localize(panel, curLang);
    }
    if (!preserveNotice) {
      const tr = translator(curLang);
      setStatusText(
        result.label
          ? `${result.label} · ${result.confidence}% (${tr("simulación")})`
          : `${symbol} · ${tr("gesto con movimiento")}`,
      );
      setProgress(result.confidence);
    }
  }, []);

  const startSession = useCallback(
    async (clip?: File) => {
      const curBind = liveRef.current.bind;
      if (!curBind) return;
      stopSession();
      const id = ++sessionRef.current;
      const selectedLang = liveRef.current.lang;
      const selectedScope = liveRef.current.scope;
      const liveCam = !clip;
      setRunning(true);
      setIsLiveCamera(liveCam);
      setMirror(liveCam);
      liveRef.current.mirror = liveCam;
      setActiveSample("");
      setStatusText(translator(selectedLang)("Preparando el lector…"));
      setProgress(0);

      try {
        const { HandLandmarker, PoseLandmarker } = await window.vision();
        const wasmFiles = {
          wasmLoaderPath: "/mediapipe/vision_wasm_internal.js",
          wasmBinaryPath: "/mediapipe/vision_wasm_internal.wasm",
        };
        const handPromise = HandLandmarker.createFromOptions(wasmFiles, {
          baseOptions: {
            modelAssetPath:
              "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
          },
          runningMode: "VIDEO",
          numHands: 2,
          minHandDetectionConfidence: 0.45,
          minHandPresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        }).then((hand) => {
          if (id !== sessionRef.current) {
            hand.close();
            return undefined;
          }
          detectorRef.current = hand;
          return hand;
        });

        const posePromise = PoseLandmarker.createFromOptions(wasmFiles, {
          baseOptions: {
            modelAssetPath:
              "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
          },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        })
          .then((pose) => {
            if (id !== sessionRef.current) {
              pose.close();
              return undefined;
            }
            poseDetectorRef.current = pose;
            return pose;
          })
          .catch(() => undefined);

        const [handModel, poseModel] = await Promise.all([handPromise, posePromise]);
        if (!handModel || id !== sessionRef.current) {
          if (handModel && detectorRef.current === handModel) {
            handModel.close();
            detectorRef.current = undefined;
          }
          if (poseModel && poseDetectorRef.current === poseModel) {
            poseModel.close();
            poseDetectorRef.current = undefined;
          }
          return;
        }
        const model = handModel;
        bodyRef.current = undefined;

        const video = videoRef.current;
        if (!video) {
          model.close();
          poseModel?.close();
          return;
        }
        if (clip) {
          urlRef.current = URL.createObjectURL(clip);
          video.src = urlRef.current;
          video.playbackRate = 0.75;
        } else {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
          });
          if (id !== sessionRef.current) return stream.getTracks().forEach((track) => track.stop());
          video.srcObject = stream;
          video.playbackRate = 1;
          stream.getVideoTracks()[0]!.onended = () => {
            if (id === sessionRef.current) stopSession();
          };
        }
        video.onended = () => {
          if (id === sessionRef.current) stopSession("Video terminado", true);
        };
        await video.play();
        if (id !== sessionRef.current) return;

        let activeScope = selectedScope;
        let activeLang = selectedLang;
        let reader = createUnifiedReader(curBind, activeLang, activeScope, handleCommit);
        readerRef.current = reader;

        const stepThrough =
          Boolean(clip) &&
          (activeScope === "words" || activeScope === "all") &&
          Number.isFinite(video.duration) &&
          video.seekable.length > 0;
        let lastVideoMs = -1;
        let lastMpTs = 0;

        function readFrame(time: number) {
          if (id !== sessionRef.current || !video) return;
          if (liveRef.current.scope !== activeScope || liveRef.current.lang !== activeLang) {
            activeScope = liveRef.current.scope;
            activeLang = liveRef.current.lang;
            reader = createUnifiedReader(curBind!, activeLang, activeScope, handleCommit);
            readerRef.current = reader;
            setProgress(0);
          }
          if (
            video.readyState >= 2 &&
            video.videoWidth > 0 &&
            (lastVideoMs < 0 || Math.abs(time - lastVideoMs) >= 45)
          ) {
            lastVideoMs = time;
            const mpTs = Math.max(lastMpTs + 1, Math.round(stepThrough ? time : performance.now()));
            lastMpTs = mpTs;
            try {
              const t0 = performance.now();
              const result = model.detectForVideo(video, mpTs);
              const aspect = video.videoHeight / video.videoWidth;
              if (poseModel) {
                try {
                  const poseRes = poseModel.detectForVideo(video, mpTs);
                  const rawPose = poseRes.landmarks[0];
                  const nextBody = rawPose ? bodyFrameFromPose(rawPose, aspect) : undefined;
                  bodyRef.current = nextBody ? smoothBodyFrame(bodyRef.current, nextBody) : undefined;
                } catch {
                  // Pose tracking is additive; keep hand recognition running on pose hiccups.
                }
              }
              const hand = result.landmarks[0];
              const otherRaw = result.landmarks[1];
              const reportedLeft = result.handedness[0]?.[0]?.categoryName === "Left";
              const scale = (p: Point3) => ({ x: p.x, y: p.y * aspect, z: p.z });
              const pts = hand ? hand.map(scale) : [];
              const otherPts = otherRaw ? otherRaw.map(scale) : [];
              const worldPts = result.worldLandmarks?.[0];

              const out = reader.step(pts, otherPts, reportedLeft, time, bodyRef.current, worldPts);
              const inferenceMs = performance.now() - t0;

              syncCanvasSize(video.videoWidth, video.videoHeight);
              const trailRaw = out.trail.map((p) => ({ x: p.x, y: p.y / aspect, z: p.z }));
              const debugFrame = {
                rawLandmarks: hand,
                other: otherRaw,
                body: bodyRef.current,
                bodyAspect: aspect,
                bodyCue: out.bodyCue,
                result: out.recognition,
                reportedLeft,
                mirror: liveRef.current.mirror,
                showLabels: liveRef.current.debugOpen,
                trail: trailRaw,
                inferenceMs,
              };
              if (overlayRef.current) drawHandOverlay(overlayRef.current, debugFrame);
              if (liveRef.current.debugOpen && debugPanelRef.current) {
                renderDebuggerPanel(debugPanelRef.current, debugFrame, activeLang);
                localize(debugPanelRef.current, activeLang);
              }

              setProgress(Math.round(out.progress * 100));
              const tr = translator(activeLang);
              if (out.commit) handleCommit(out.commit);

              if (out.wordDetected) {
                setStatusText(`${out.wordDetected} · ${tr("Baja la mano")}`);
              } else if (out.displayLabel) {
                setStatusText(out.confidence > 0 ? `${out.displayLabel} · ${out.confidence}%` : out.displayLabel);
              } else if (out.twoHanded) {
                setStatusText(tr("2 manos"));
              } else if (out.hasHand) {
                const hint = out.recognition.candidates[0];
                setStatusText(
                  hint && hint.confidence >= 35
                    ? `${activeLang === "asl" ? "" : "¿"}${hint.label}? (${hint.confidence}%)`
                    : tr(activeScope === "words" ? "Haz una seña" : "Ajusta la mano"),
                );
              } else {
                setStatusText(tr("Muestra una mano"));
              }
            } catch {
              return stopSession("No se pudo leer el video.");
            }
          }
        }

        function liveLoop() {
          if (id !== sessionRef.current || !video) return;
          frameRef.current = requestAnimationFrame(liveLoop);
          readFrame(video.currentTime * 1000);
        }

        if (!stepThrough) {
          liveLoop();
          return;
        }

        video.pause();
        const interval = 62;
        let sample = 5;
        let started = 0;
        function seek() {
          if (id !== sessionRef.current || !video) return;
          started = performance.now();
          video.currentTime = sample / 1000;
        }
        video.onseeked = () => {
          if (id !== sessionRef.current || !video) return;
          readFrame(sample);
          if (id !== sessionRef.current) return;
          sample += interval;
          if (sample >= video.duration * 1000) return stopSession("Video terminado", true);
          seekTimerRef.current = window.setTimeout(
            seek,
            Math.max(0, interval / video.playbackRate - (performance.now() - started)),
          );
        };
        seek();
      } catch {
        if (id === sessionRef.current) {
          stopSession(
            !detectorRef.current
              ? "No se pudo cargar el lector. Revisa tu conexión."
              : clip
                ? "No se pudo abrir el video."
                : "No se pudo abrir la cámara. Revisa los permisos.",
          );
        }
      }
    },
    [handleCommit, stopSession],
  );

  // Stop camera and speech cleanly on unmount or page hide.
  useEffect(() => {
    const onHide = () => stopSession();
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      stopSession();
    };
  }, [stopSession]);

  // Keep screen awake while live camera recognition is active.
  useEffect(() => {
    if (!isLiveCamera || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | undefined;
    let done = false;
    const hold = () => {
      if (document.visibilityState !== "visible") return;
      void navigator.wakeLock.request("screen").then(
        (next) => (done ? void next.release() : (lock = next)),
        () => {},
      );
    };
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", hold);
      void lock?.release();
    };
  }, [isLiveCamera]);

  // Show an offline pose preview when Debugger is opened without an active camera.
  useEffect(() => {
    if (running) return;
    const notice = sessionNoticeRef.current;
    if (debugOpen && supported.symbols.length > 0) {
      const target = supported.symbols.includes(activeSample) ? activeSample : supported.symbols[0]!;
      runSamplePose(target, Boolean(notice));
      if (notice) {
        setStatusText(translator(lang)(notice));
        setProgress(0);
      }
    } else {
      overlayRef.current?.getContext("2d")?.clearRect(0, 0, overlayRef.current.width, overlayRef.current.height);
      if (debugOpen && debugPanelRef.current) {
        renderDebuggerPanel(debugPanelRef.current, {
          result: { label: "", confidence: 0, candidates: [], analysis: undefined, usedLeft: false },
          mirror: false,
          showLabels: true,
        });
        localize(debugPanelRef.current, lang);
      }
      setStatusText(notice ? translator(lang)(notice) : "");
      setProgress(0);
    }
  }, [debugOpen, running, lang, scope, supported.symbols, activeSample, runSamplePose]);

  const showStageOverlay = running || (debugOpen && supported.symbols.length > 0);
  const fitClass = isLiveCamera ? "fit-cover" : "fit-contain";

  return createElement(
    "div",
    { className: "reader-screen", "aria-label": t("Señas → Texto") },
    // Full-screen camera & 21-point hand skeleton overlay covering the entire usable viewport
    createElement(
      "div",
      { className: "reader-canvas-wrap" },
      createElement("video", {
        ref: videoRef,
        playsInline: true,
        muted: true,
        hidden: !running,
        className: `${fitClass}${mirror && isLiveCamera ? " mirrored" : ""}`,
      }),
      createElement("canvas", {
        ref: overlayRef,
        "aria-label": t("Mapa de mano y dedos"),
        className: fitClass,
        hidden: !showStageOverlay,
      }),
      createElement("div", { className: "reader-scrim-top", "aria-hidden": "true" }),
      createElement("div", { className: "reader-scrim-bottom", "aria-hidden": "true" }),
    ),

    // Floating secondary control strip directly under the shared app header
    createElement(
      "div",
      { className: "reader-topbar", style: { paddingTop: `${Math.max(60, topOffset + 10)}px` } },
      createElement(
        "div",
        { className: "reader-controls" },
        createElement(
          "div",
          { className: "reader-seg", role: "group", "aria-label": t("Modo") },
          ...SCOPES.map(([id, label]) =>
            createElement(
              "button",
              {
                key: id,
                type: "button",
                className: "reader-pill",
                "aria-pressed": String(scope === id),
                onClick: () => {
                  sessionNoticeRef.current = "";
                  setScope(id);
                  setActiveSample("");
                },
              },
              t(label),
            ),
          ),
        ),
        createElement(
          "div",
          { className: "reader-actions" },
          createElement(
            "button",
            {
              type: "button",
              id: "reader-auto",
              role: "switch",
              className: "reader-toggle reader-toggle-accent",
              "aria-checked": String(autoSpeak),
              disabled: !canSpeak,
              onClick: () => {
                if (autoSpeak) cancelVoice();
                setAutoSpeak((prev) => !prev);
              },
            },
            createElement("span", null, t("Voz automática")),
            createElement(
              "span",
              { className: "reader-switch-track", "aria-hidden": "true" },
              createElement("span", { className: "reader-switch-thumb" }),
            ),
          ),
          isLiveCamera &&
            createElement(
              "button",
              {
                type: "button",
                role: "switch",
                className: "reader-toggle",
                "aria-checked": String(mirror),
                onClick: () => setMirror((m) => !m),
              },
              createElement("span", null, t("Espejo")),
              createElement(
                "span",
                { className: "reader-switch-track", "aria-hidden": "true" },
                createElement("span", { className: "reader-switch-thumb" }),
              ),
            ),
          createElement(
            "button",
            {
              type: "button",
              id: "debug-toggle",
              role: "switch",
              className: "reader-toggle",
              "aria-checked": String(debugOpen),
              onClick: () => {
                sessionNoticeRef.current = "";
                setDebugOpen((d) => !d);
              },
            },
            createElement("span", null, t("Depurador")),
            createElement(
              "span",
              { className: "reader-switch-track", "aria-hidden": "true" },
              createElement("span", { className: "reader-switch-thumb" }),
            ),
          ),
        ),
      ),
    ),

    // Idle full-screen prompt before camera starts (hidden when camera or debugger preview is active)
    !showStageOverlay &&
      createElement(
        "div",
        { className: "reader-empty" },
        createElement(
          "div",
          { className: "reader-empty-card" },
          createElement("p", { className: "reader-empty-title" }, `${t("Señas → Texto")} · ${lang.toUpperCase()}`),
          createElement(
            "p",
            { className: "reader-empty-sub" },
            scope === "all"
              ? `${supported.words.length} ${t("palabras")} · ${supported.symbols.length} ${t("letras y números")}`
              : scope === "words"
                ? `${supported.words.length} ${t("palabras")}`
                : supported.symbols.join(" "),
          ),
          createElement(
            "div",
            { className: "reader-empty-btns" },
            hasCamera &&
              createElement(
                "button",
                {
                  type: "button",
                  className: "reader-btn reader-btn-primary",
                  disabled: !bind,
                  onClick: () => void startSession(),
                },
                t("Usar cámara"),
              ),
            createElement(
              "button",
              {
                type: "button",
                className: "reader-btn",
                disabled: !bind,
                onClick: () => fileInputRef.current?.click(),
              },
              t("Elegir video"),
            ),
          ),
          supported.words.length > 0 &&
            createElement(
              "details",
              { className: "reader-vocab" },
              createElement("summary", null, `${t("Palabras")} (${supported.words.length})`),
              createElement("p", null, supported.words.join(" · ")),
            ),
        ),
      ),

    // Floating Hand-Finger Debugger drawer (docked without blocking the camera)
    createElement(
      "section",
      {
        ref: debugPanelRef,
        id: "reader-debugger",
        className: "reader-debugger-float",
        "aria-label": t("Depurador de mano y dedos"),
        hidden: !debugOpen,
      },
      supported.symbols.length > 0 &&
        createElement(
          "div",
          { className: "dbg-block" },
          createElement("div", { className: "dbg-title" }, t("Probar seña (mapa 21 puntos)")),
          createElement(
            "div",
            { id: "debug-samples", className: "dbg-samples" },
            ...supported.symbols.map((sym) =>
              createElement(
                "button",
                {
                  key: sym,
                  type: "button",
                  className: "dbg-pill",
                  "data-symbol": sym,
                  "aria-pressed": String(!running && sym === activeSample),
                  onClick: () => {
                    if (running) stopSession();
                    runSamplePose(sym);
                  },
                },
                sym,
              ),
            ),
          ),
        ),
      createElement("div", { className: "dbg-title" }, t("Estado de dedos (MCP / PIP / DIP · distancia al pulgar)")),
      createElement("div", { className: "dbg-fingers", "data-debug-fingers": "" }),
      createElement("div", { className: "dbg-meta", "data-debug-meta": "" }),
      createElement("div", { className: "dbg-title" }, t("Mejores coincidencias")),
      createElement("div", { className: "dbg-candidates", "data-debug-candidates": "" }),
    ),

    // Hidden video file input shared by idle card & bottom bar
    createElement("input", {
      ref: fileInputRef,
      id: "clip",
      type: "file",
      accept: "video/*",
      hidden: true,
      onChange: (e: ChangeEvent<HTMLInputElement>) => {
        const input = e.currentTarget;
        const clip = input.files?.[0];
        input.value = "";
        if (clip) void startSession(clip);
      },
    }),

    // Floating Bottom Sign-to-Speech HUD
    createElement(
      "div",
      { className: "reader-bottom" },
      createElement(
        "div",
        { className: "reader-readout" },
        createElement(
          "div",
          { className: "reader-status-row" },
          statusText
            ? createElement("output", { "aria-live": "polite", "aria-label": t("Seña detectada") }, statusText)
            : createElement("span"),
          speakingCount > 0 && createElement("span", { className: "reader-speaking" }, t("Hablando…")),
        ),
        scope !== "words" &&
          createElement(
            "div",
            { className: "hold-track" },
            createElement("div", { id: "hold-progress", style: { width: `${progress}%` } }),
          ),
      ),
      choices.length > 0 &&
        createElement(
          "select",
          {
            className: "reader-btn",
            value: "",
            "aria-label": t("Elige la palabra"),
            onChange: (e: ChangeEvent<HTMLSelectElement>) =>
              choose(e.currentTarget.value === "-" ? "" : e.currentTarget.value),
          },
          createElement("option", { value: "", disabled: true }, t("Elige la palabra")),
          ...choices.map((word) => createElement("option", { key: word, value: word }, word)),
          createElement("option", { value: "-" }, t("Omitir")),
        ),
      createElement("textarea", {
        rows: 2,
        className: "reader-transcript",
        placeholder: t("Texto reconocido"),
        "aria-label": t("Texto reconocido"),
        spellCheck: false,
        value: transcript,
        onChange: (e: ChangeEvent<HTMLTextAreaElement>) => editTranscript(e.currentTarget.value),
      }),
      createElement(
        "div",
        { className: "reader-footer-bar" },
        running
          ? createElement(
              "button",
              {
                type: "button",
                className: "reader-btn reader-btn-danger",
                onClick: () => stopSession("", isLiveCamera),
              },
              t("Detener"),
            )
          : hasCamera &&
              createElement(
                "button",
                {
                  type: "button",
                  className: "reader-btn reader-btn-primary",
                  disabled: !bind,
                  onClick: () => void startSession(),
                },
                t("Cámara"),
              ),
        !running &&
          createElement(
            "button",
            {
              type: "button",
              className: "reader-btn",
              disabled: !bind,
              onClick: () => fileInputRef.current?.click(),
            },
            t("Video"),
          ),
        createElement(
          "button",
          {
            type: "button",
            className: "reader-btn",
            onClick: () => handleCommit({ text: " ", kind: "space" }),
          },
          t("Espacio"),
        ),
        createElement(
          "button",
          {
            type: "button",
            className: "reader-btn",
            onClick: () => editTranscript(transcriptRef.current.slice(0, -1)),
          },
          t("Borrar"),
        ),
        createElement(
          "button",
          {
            type: "button",
            className: "reader-btn",
            onClick: () => {
              editTranscript("");
              pending.current = [];
              setChoices([]);
              readerRef.current?.reset();
            },
          },
          t("Limpiar"),
        ),
        createElement(
          "button",
          {
            type: "button",
            id: "reader-speak",
            className: "reader-btn",
            disabled: !transcript.trim() || !canSpeak,
            onClick: () => (speakingCount > 0 ? cancelVoice() : readAloud(transcript)),
          },
          t(speakingCount > 0 ? "Detener voz" : "Leer en voz alta"),
        ),
        createElement(
          "button",
          {
            type: "button",
            id: "use-text",
            className: "reader-btn reader-btn-primary",
            disabled: !transcript.trim() || choices.length > 0,
            onClick: () => {
              const value = transcriptRef.current.trim();
              stopSession();
              const signs = recognized.current?.flatMap(({ kind, text }) =>
                kind === "word" || /^\d+$/.test(text)
                  ? signForGloss(lang, text)
                  : Array.from(text, (letter) => languages[lang].letters[letter.toLowerCase()]),
              );
              if (value) onUseText(value, signs?.every((sign) => sign !== undefined) ? signs : undefined);
            },
          },
          t("Ver en 3D"),
        ),
      ),
      voiceError &&
        createElement(
          "small",
          { className: "reader-note reader-error", role: "alert" },
          t("No se pudo reproducir la voz."),
        ),
      createElement(
        "small",
        { className: "reader-note" },
        `${t("El video se procesa en tu dispositivo.")} `,
        createElement(
          "a",
          {
            href: "https://ai.google.dev/edge/mediapipe/solutions/guide#privacy",
            target: "_blank",
            rel: "noopener",
          },
          "MediaPipe",
        ),
        ` ${t("envía métricas de uso a Google.")}`,
      ),
    ),
  );
}
