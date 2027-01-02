import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  Share,
  type GestureResponderEvent,
  Text,
  TextInput,
  useColorScheme,
  useWindowDimensions,
  View,
  type TextStyle,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { duration } from "./core/timeline";
import { normalize } from "./core/translate";
import { DictionaryModal } from "./dictionary";
import { translator } from "./i18n";
import { Icon, type IconName } from "./icon";
import { shared, wordPath } from "./share";
import type { Sign } from "./core/types";
import { planPhrase } from "./core/phrase";
import { languages, type LanguageId } from "./languages";
import { groups } from "./languages/words";
import { loadModels } from "./models";
import { transitionTime } from "./core/biomechanics";
import { figureTimeline, sampleFigure, type MotionStep } from "./core/motion";
import {
  INACCURACY_REASONS,
  isInternallyFlagged,
  listInternalFlags,
  schedulePendingReportFlush,
  submitInaccuracyReport,
  type InaccuracyReason,
} from "./reports";
import { SignReaderView } from "./reader/view";
import { renderProfile } from "./render/models";
import { createSignerScene, VIEWS, type Surface, type View as Angle } from "./render/scene";
import { canListen, listen, type Status } from "./speech";
import { Stage } from "./stage";
import { speakOwned, stopAllVoice, stopOwned } from "./voice";

const SITE = "https://signa.cesargdm.com";
const web = Platform.OS === "web";
const params = new URLSearchParams(web ? location.search : "");
const page = web ? wordPath(location.pathname) : undefined;
if (web && location.pathname === "/en") params.set("lang", "asl");
if (page) {
  params.set("lang", page.lang);
  params.set("text", page.word);
}
/** Choices kept between visits. The address still wins over them. */
const saved: { lang?: string; face?: string; speed?: number } = (() => {
  try {
    return JSON.parse((web && localStorage.getItem("ensenas")) || "{}") ?? {};
  } catch {
    return {};
  }
})();

const palettes = {
  light: {
    bg: "#ffffff",
    surface: "#edf2f7",
    ink: "#0f172a",
    muted: "#475569",
    accent: "#1d4ed8",
    onAccent: "#fff",
    mic: "#0f766e",
  },
  dark: {
    bg: "#0b0f17",
    surface: "#172033",
    ink: "#f1f5f9",
    muted: "#a8b4c7",
    accent: "#f59e0b",
    onAccent: "#0b0f17",
    mic: "#34d399",
  },
};

const ANGLES = [
  ["front", "De frente"],
  ["full", "Cuerpo entero"],
  ["quarter", "Tres cuartos"],
  ["side", "De lado"],
  ["own", "Como señante"],
] as const;
const FACES = [
  ["male", "Masculino"],
  ["female", "Femenino"],
] as const;
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5].map((s) => [s, `${s}×`] as const);
const LANGUAGES = [
  ["lsm", "LSM"],
  ["asl", "ASL"],
] as const;
type AppMode = "text-to-sign" | "sign-to-text";

/** A dropdown that is open, anchored where it was pressed. */
type Menu = { x: number; y: number; options: { title: string; on: boolean; pick(): void }[] };

const STATUS: Record<Status, string> = {
  connecting: "Conectando…",
  ready: "Escuchando",
  speech: "Oigo tu voz…",
  downloading: "Descargando el dictado…",
};

const PROBLEMS: Record<string, string> = {
  tap: "Toca el micrófono otra vez para activar el dictado.",
  "not-allowed": "Permite el micrófono para hablar.",
  "not-allowed-permanent": "Permite el micrófono en los ajustes del dispositivo para hablar.",
  network: web
    ? "No se pudo dictar. Revisa tu conexión o prueba en Chrome o Safari."
    : "No se pudo dictar. Revisa tu conexión.",
  deaf: "Este navegador te oye pero no escribe nada. Prueba en Chrome o Safari.",
  aborted: web
    ? "El dictado se cierra solo. Cierra otras pestañas que usen el micrófono o prueba en Chrome o Safari."
    : "El dictado se cierra solo. Cierra otras apps que usen el micrófono.",
};

type Scene = Awaited<ReturnType<typeof createSignerScene>>;

export function App() {
  const dark = useColorScheme() === "dark";
  const c = palettes[dark ? "dark" : "light"];
  const window = useWindowDimensions();

  // A first visit in English starts with ASL.
  const [lang, setLang] = useState<LanguageId>(
    (params.get("lang") ??
      saved.lang ??
      ((web ? navigator.language : Intl.DateTimeFormat().resolvedOptions().locale).startsWith("en")
        ? "asl"
        : "lsm")) === "asl"
      ? "asl"
      : "lsm",
  );
  const t = translator(lang);
  const [face, setFace] = useState((params.get("face") ?? saved.face) === "female" ? "female" : "male");
  const [angle, setAngle] = useState<Angle>(
    (params.get("view") ?? "") in VIEWS ? (params.get("view") as Angle) : "front",
  );
  const [speed, setSpeed] = useState(SPEEDS.find(([s]) => s === saved.speed)?.[0] ?? 1);
  const [closeUp, setCloseUp] = useState(params.has("close"));
  const [aloud, setAloud] = useState(false);
  const [appMode, setAppMode] = useState<AppMode>(
    web && (params.get("mode") === "sign-to-text" || params.get("mode") === "reader") ? "sign-to-text" : "text-to-sign",
  );
  const [headerHeight, setHeaderHeight] = useState(56);
  const [text, setText] = useState(params.get("text") ?? "");
  const [words, setWords] = useState<string[]>([]);
  const [now, setNow] = useState("");
  const [word, setWord] = useState(-1);
  const [wordEnd, setWordEnd] = useState(-1);
  const [status, setStatus] = useState<Status>();
  const [caption, setCaption] = useState("");
  const [micSettingsPrompt, setMicSettingsPrompt] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [dictionary, setDictionary] = useState(false);
  const [menu, setMenu] = useState<Menu>();
  const [settings, setSettings] = useState(false);
  const [heights, setHeights] = useState({ stage: 0, top: 0, bottom: 0 });
  const [scene, setScene] = useState<Scene>();
  const [failed, setFailed] = useState("");
  const [reportSnapshot, setReportSnapshot] = useState<{
    lang: LanguageId;
    gloss: string;
    word: string;
    text: string;
    angle: Angle;
  }>();
  const [reportReason, setReportReason] = useState<InaccuracyReason>("wrong-sign");
  const [reportNote, setReportNote] = useState("");
  const [reporting, setReporting] = useState(false);

  // The frame loop and the speech callbacks outlive renders, so they read the latest values here.
  const player = useRef({ steps: [] as MotionStep[], time: 0, total: 0, dirty: true });
  const live = useRef({ speed, closeUp, aloud, lang, appMode });
  live.current = { speed, closeUp, aloud, lang, appMode };
  const stop = useRef<() => void>(undefined);
  const count = useRef(0);
  const strip = useRef<ScrollViewInstance>(null);
  const offsets = useRef<number[]>([]);

  const speak = (phrase: string, asked = false) => {
    // Not while dictating, or the app would hear itself.
    if (!(asked || live.current.aloud) || stop.current) return;
    speakOwned("app", phrase, { language: live.current.lang === "asl" ? "en-US" : "es-MX" }, true);
  };

  const showCaption = (next: string, offerMicSettings = false) => {
    setCaption(next);
    setMicSettingsPrompt(offerMicSettings);
  };

  const show = (next: string[]) => {
    count.current = next.length;
    setWords(next);
  };

  const say = (phrase: string | Sign, recognized?: Sign[]) => {
    if (!scene) return;
    const plan = planPhrase(recognized ?? phrase, languages[live.current.lang]);
    const steps = figureTimeline(scene.bind, plan.tokens);
    scene.frame(steps);
    player.current = { steps, time: 0, total: duration(steps), dirty: true };
    setWord(-1);
    setWordEnd(-1);
    showCaption("");
    show(plan.words);
    speak(typeof phrase === "string" ? phrase : phrase.gloss);
  };

  /** Signing is slower than speech, so new phrases wait their turn. */
  const queue = (phrase: string, previous?: string) => {
    if (!scene) return;
    const plan = planPhrase(phrase, languages[live.current.lang], previous);
    const next = figureTimeline(scene.bind, plan.tokens);
    if (!next.length) return;
    const playing = player.current;
    const last = playing.steps.at(-1);
    if (last) next[0]!.travel = transitionTime(last.state, next[0]!.state);
    if (playing.time >= playing.total) {
      playing.steps = playing.steps.slice(-1).map((step) => ({ ...step, word: -1, wordEnd: -1 }));
      playing.total = duration(playing.steps);
      playing.time = playing.total;
      count.current = 0;
      setWords([]);
    }
    const offset = count.current;
    playing.steps.push(
      ...next.map((step) => ({ ...step, word: step.word + offset, wordEnd: (step.wordEnd ?? step.word) + offset })),
    );
    scene.frame(playing.steps);
    playing.total += duration(next);
    playing.dirty = true;
    count.current += plan.words.length;
    setWords((shown) => [...shown.slice(0, offset), ...plan.words]);
  };

  // The word being signed, or the last one signed.
  const sharing = words.slice(Math.max(0, word), wordEnd + 1).join(" ") || text;
  const reportTarget = now || sharing.trim();
  const reportEndpoint = web ? "/api/report" : `${SITE}/api/report`;

  const openReport = () => {
    if (!reportTarget) return;
    setReportSnapshot({
      lang,
      gloss: now || reportTarget,
      word: sharing.trim() || reportTarget,
      text: text.trim() || reportTarget,
      angle,
    });
    setReportReason("wrong-sign");
    setReportNote("");
  };

  useEffect(() => schedulePendingReportFlush(reportEndpoint), [reportEndpoint]);

  const sendReport = async () => {
    if (!reportSnapshot || reporting) return;
    setReporting(true);
    try {
      const saved = await submitInaccuracyReport(
        {
          ...reportSnapshot,
          reason: reportReason,
          note: reportNote,
          platform: Platform.OS,
        },
        reportEndpoint,
      );
      setReportSnapshot(undefined);
      setReportNote("");
      showCaption(t(saved.synced ? "Reporte enviado" : "Guardado localmente"));
    } finally {
      setReporting(false);
    }
  };

  const share = async () => {
    const { title, query } = shared(sharing, lang);
    const url = `${SITE}/?${query}`;
    try {
      await Share.share(web ? { url, title, message: title } : { message: `${title}\n${url}` });
    } catch (error) {
      // Closing the share sheet is not a failure.
      if (!web || (error as Error).name === "AbortError") return;
      await navigator.clipboard?.writeText(url).then(
        () => showCaption(translator(live.current.lang)("Enlace copiado")),
        () => showCaption(url),
      );
    }
  };

  const openDeviceSettings = () => {
    void Linking.openSettings().catch(() => {});
  };

  const dictate = () => {
    if (stop.current) return stop.current();
    stopAllVoice();
    showCaption("");
    setStatus("connecting");
    const end = listen(live.current.lang === "asl" ? "en-US" : "es-MX", {
      heard(phrase, final, previous) {
        showCaption(phrase);
        if (final) queue(phrase, previous);
      },
      status: setStatus,
      // ?debug shows what the recognizer reports.
      log: params.has("debug") ? (line) => setLog((lines) => [...lines.slice(-20), line]) : undefined,
      stopped(error) {
        // A session that was replaced reports late.
        if (stop.current !== end) return;
        stop.current = undefined;
        setStatus(undefined);
        if (error) {
          const translate = translator(live.current.lang);
          const message = translate(PROBLEMS[error] ?? "No se pudo usar el micrófono.");
          const needsSettings = !web && (error === "not-allowed" || error === "not-allowed-permanent");
          showCaption(message, needsSettings);
          if (!web && error === "not-allowed-permanent") {
            Alert.alert(translate("Permiso de micrófono"), message, [
              { text: translate("Cancelar"), style: "cancel" },
              { text: translate("Abrir ajustes"), onPress: openDeviceSettings },
            ]);
          }
        }
      },
    });
    stop.current = end;
  };

  useEffect(() => {
    if (web) document.documentElement.lang = lang === "asl" ? "en" : "es-MX";
  }, [lang]);

  useEffect(() => {
    if (appMode === "sign-to-text") {
      stop.current?.();
      stop.current = undefined;
      setStatus(undefined);
    } else {
      player.current.dirty = true;
    }
  }, [appMode]);

  const onSurface = async (surface: Surface) => {
    const sheet = web && params.has("sheet");
    const hardware = sheet || typeof navigator === "undefined" ? undefined : navigator;
    const adapter = await hardware?.gpu?.requestAdapter().catch(() => null);
    const profile = renderProfile(hardware ?? {}, adapter?.info?.isFallbackAdapter);
    try {
      const { models, upgrade } = await loadModels(profile.lite, sheet);
      const scene = await createSignerScene(surface, models, profile);
      setScene(scene);
      upgrade?.(async (finer) => {
        await scene.refine(finer);
        player.current.dirty = true;
      });
    } catch (error) {
      console.error(error);
      setFailed("No se pudo mostrar la persona 3D en este dispositivo.");
    }
  };

  useEffect(() => {
    // Everything is kept on the device after the first visit. The dev server has no worker.
    if (web && !__DEV__) void navigator.serviceWorker?.register("/sw.js");
    // An installed app asks the browser not to evict what it works offline with.
    if (web && matchMedia("(display-mode: standalone)").matches) void navigator.storage?.persist?.();
  }, []);

  useEffect(() => {
    if (!web) return;
    try {
      localStorage.setItem("ensenas", JSON.stringify({ lang, face, speed }));
    } catch {
      // Storage can be blocked; the choices just don't stick.
    }
  }, [lang, face, speed]);

  // The screen stays on while someone is dictating to it.
  const listening = !!status;
  useEffect(() => {
    if (!web || !listening || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | undefined;
    let done = false;
    // The browser drops the lock whenever the page is hidden.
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
  }, [listening]);

  useEffect(() => {
    if (!scene) return;
    if (web && params.has("sheet")) return void renderSheet(scene, lang);
    // A sign's own page plays that entry, which phrase translation could rewrite ("us" → WE).
    const entry =
      page && Object.hasOwn(languages[page.lang].words, page.word) ? languages[page.lang].words[page.word] : undefined;
    say(entry ?? params.get("text") ?? (lang === "asl" ? "hello" : "hola"));
    let last = performance.now();
    let idleClock = 0;
    let lastIdleRender = 0;
    let frame = requestAnimationFrame(function draw(at: number) {
      // Pause 3D rendering while full-screen sign-to-text camera mode is active or tab is hidden.
      if (live.current.appMode === "sign-to-text" || (web && document.hidden)) {
        last = at;
        frame = requestAnimationFrame(draw);
        return;
      }
      const playing = player.current;
      const dt = Math.min(100, Math.max(0, at - last));
      last = at;
      idleClock += dt / 1000;
      const active = playing.time < playing.total;
      if (active) playing.time = Math.min(playing.total, playing.time + dt * live.current.speed);
      // Keep gentle breathing, blinks, and micro-gaze alive (~30 fps when idle) instead of freezing.
      const idleTick = !active && !live.current.closeUp && at - lastIdleRender >= 33;
      if (active || playing.dirty || idleTick) {
        const stateChanged = active || playing.dirty;
        playing.dirty = false;
        lastIdleRender = at;
        const current = sampleFigure(playing.steps, playing.time);
        if (current) {
          scene.render(current, live.current.closeUp, idleClock, active);
          if (stateChanged) {
            setNow(current.label);
            setWord(current.word);
            setWordEnd(current.wordEnd);
          }
        }
      }
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, [scene]);

  // Keeps the word being signed in sight.
  useEffect(() => strip.current?.scrollTo({ x: Math.max(0, (offsets.current[word] ?? 0) - 80) }), [word]);
  useEffect(() => {
    if (heights.stage && !params.has("sheet")) {
      scene?.cover(heights.top / heights.stage, heights.bottom / heights.stage);
      player.current.dirty = true;
    }
  }, [scene, heights]);
  useEffect(() => {
    scene?.setFace(face, lang);
    player.current.dirty = true;
  }, [scene, face, lang]);
  useEffect(() => {
    if (!scene) return;
    let active = true;
    function apply() {
      if (!active) return;
      scene?.look(angle);
      player.current.dirty = true;
    }
    if (angle === "full") {
      void scene.prepareFullBody().then(apply, () => {
        if (active) setAngle("front");
      });
    } else apply();
    return () => {
      active = false;
    };
  }, [scene, angle]);
  useEffect(() => {
    player.current.dirty = true;
    if (!scene || closeUp || angle === "own" || angle === "full" || appMode !== "text-to-sign" || params.has("sheet"))
      return;
    const frame = requestAnimationFrame(() => {
      void scene.prepareFullBody().then(
        () => {
          player.current.dirty = true;
        },
        () => {},
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [scene, angle, closeUp, appMode]);

  const drag = useMemo(() => {
    let x = 0;
    let y = 0;
    let moved = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => (x = y = moved = 0),
      onPanResponderMove: (_, g) => {
        scene?.orbit(g.dx - x, g.dy - y);
        player.current.dirty = true;
        moved = Math.max(moved, Math.hypot(g.dx, g.dy));
        x = g.dx;
        y = g.dy;
      },
      onPanResponderRelease: () => {
        scene?.frame(player.current.steps);
        player.current.dirty = true;
        // A tap, not a drag: play the signs again from the start.
        if (moved < 8) player.current.time = 0;
      },
    });
  }, [scene]);

  const label: TextStyle = { color: c.ink, fontSize: 13, fontWeight: "700" };
  const small: TextStyle = { color: c.muted, fontSize: 12 };

  const flat = { backgroundColor: c.bg };
  const headerFlat = { backgroundColor: appMode === "sign-to-text" && dark ? c.surface : c.bg };
  const popover = {
    backgroundColor: c.bg,
    boxShadow: dark ? "0 6px 20px rgba(0,0,0,0.3)" : "0 4px 16px rgba(15,23,42,0.08)",
  };

  /** With an icon the title is only announced. */
  const chip = (
    title: string,
    on: boolean,
    press: (e: GestureResponderEvent) => void,
    key = title,
    icon?: IconName,
    surface = flat,
  ) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ selected: on }}
      onPress={press}
      style={[
        surface,
        {
          minHeight: 40,
          minWidth: 40,
          justifyContent: "center",
          alignItems: "center",
          paddingHorizontal: icon ? 0 : 12,
          borderRadius: 20,
        },
        on && { backgroundColor: c.ink },
      ]}
    >
      {icon ? (
        <Icon name={icon} color={on ? c.bg : c.ink} />
      ) : (
        <Text style={[label, on && { color: c.bg }]}>{title}</Text>
      )}
    </Pressable>
  );

  function dropdown<T>(
    name: string,
    options: readonly (readonly [T, string])[],
    value: T,
    pick: (value: T) => void,
    surface = flat,
  ) {
    const current = options.find(([id]) => id === value)![1];
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name}: ${current}`}
        onPress={({ nativeEvent }) =>
          setMenu({
            x: nativeEvent.pageX,
            y: nativeEvent.pageY,
            options: options.map(([id, title]) => ({ title, on: id === value, pick: () => pick(id) })),
          })
        }
        style={[
          surface,
          {
            minHeight: 40,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 12,
            borderRadius: 20,
          },
        ]}
      >
        <Text style={label}>{current}</Text>
        <Text style={small}>▾</Text>
      </Pressable>
    );
  }

  // See-through, so text stays readable where the figure passes behind it.
  const veil = { backgroundColor: `${c.bg}cc`, borderRadius: 999, overflow: "hidden", paddingHorizontal: 12 } as const;
  const canvas = <Stage onSurface={onSurface} style={{ flex: 1 }} />;

  // The sheet needs a square canvas and nothing else.
  if (web && params.has("sheet")) return <View style={{ width: 300, height: 300 }}>{canvas}</View>;

  const column = { width: "100%", maxWidth: 720, alignSelf: "center", paddingHorizontal: 12 } as const;

  const switchMode = (next: AppMode) => {
    if (next === appMode) return;
    stopAllVoice();
    setAppMode(next);
  };

  const modeSwitch = web ? (
    <View
      accessibilityRole="tablist"
      style={[headerFlat, { flexDirection: "row", padding: 3, borderRadius: 22, gap: 2 }]}
    >
      {(
        [
          ["text-to-sign", "Texto → Señas"],
          ["sign-to-text", "Señas → Texto"],
        ] as const
      ).map(([id, title]) => {
        const active = appMode === id;
        return (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => switchMode(id)}
            style={{
              minHeight: 34,
              justifyContent: "center",
              paddingHorizontal: 11,
              borderRadius: 18,
              backgroundColor: active ? c.ink : "transparent",
            }}
          >
            <Text style={[label, { fontSize: 12 }, active && { color: c.bg }]}>{t(title)}</Text>
          </Pressable>
        );
      })}
    </View>
  ) : null;

  const headerRow = (
    <View
      pointerEvents="box-none"
      onLayout={({ nativeEvent }) => setHeaderHeight(nativeEvent.layout.height + 12)}
      style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}
    >
      <Text
        accessibilityRole="header"
        style={[veil, { color: c.ink, fontSize: 22, fontWeight: "800", paddingVertical: 5 }]}
      >
        Signa
      </Text>
      {modeSwitch}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {dropdown(
          t("Lengua"),
          LANGUAGES,
          lang,
          (id) => {
            stop.current?.();
            // Cleared now so the phrase below can be read aloud.
            stop.current = undefined;
            setStatus(undefined);
            live.current.lang = id;
            setLang(id);
            if (live.current.appMode === "text-to-sign") say(text || "a");
          },
          headerFlat,
        )}
        {chip(t("Señas"), false, () => setDictionary(true), "signs", "signs", headerFlat)}
        {chip(t("Ajustes"), false, () => setSettings(true), "settings", "settings", headerFlat)}
      </View>
    </View>
  );

  const top = (
    <View
      pointerEvents="box-none"
      onLayout={({ nativeEvent }) => {
        const { height } = nativeEvent.layout;
        if (appMode === "text-to-sign") setHeights((h) => ({ ...h, top: height }));
      }}
      style={[column, { gap: 8, paddingTop: 8, zIndex: 20 }]}
    >
      {headerRow}
      {appMode === "text-to-sign" && (
        <>
          <View pointerEvents="box-none" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {dropdown(
              t("Vista"),
              ANGLES.map(([id, name]) => [id, t(name)] as const),
              angle,
              (id) => {
                setAngle(id);
                if (id === "full") setCloseUp(false);
                // Picking the current view again undoes a drag.
                if (id === angle) scene?.look(id);
                player.current.dirty = true;
              },
            )}
            {dropdown(t("Velocidad"), SPEEDS, speed, setSpeed)}
            {chip(t("Acercar mano"), closeUp, () => setCloseUp(!closeUp), "zoom", "zoom")}
          </View>
          <Text style={small}>
            {t("Ninguna seña ha sido revisada por personas sordas. No sustituye a una persona intérprete.")}
          </Text>
        </>
      )}
    </View>
  );

  const backdrop = { backgroundColor: c.surface, borderRadius: 6, overflow: "hidden" } as const;
  const bottom = (
    <View
      pointerEvents="box-none"
      onLayout={({ nativeEvent }) => {
        const { height } = nativeEvent.layout;
        setHeights((h) => ({ ...h, bottom: height }));
      }}
      style={[column, { gap: 6 }]}
    >
      <View
        pointerEvents="box-none"
        style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" }}
      >
        <View pointerEvents="box-none" style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 }}>
          <Text
            accessibilityLiveRegion="polite"
            style={[{ color: c.ink, fontSize: 30, fontWeight: "800", minHeight: 40, flexShrink: 1 }, !!now && veil]}
          >
            {now}
          </Text>
          {!status && sharing.trim()
            ? chip(t("Pronunciar"), false, () => speak(sharing, true), "speaker", "speaker")
            : null}
          {!status && reportTarget ? chip(t("Reportar"), false, openReport, "report", "flag") : null}
        </View>
        {status && (
          <Text
            style={{
              color: c.bg,
              backgroundColor: c.mic,
              borderRadius: 999,
              overflow: "hidden",
              paddingHorizontal: 10,
              paddingVertical: 4,
              fontSize: 12,
              fontWeight: "700",
            }}
          >
            {t(STATUS[status])}
          </Text>
        )}
      </View>
      {words.length > 1 ? (
        <ScrollView
          ref={strip}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0, minHeight: 28 }}
          contentContainerStyle={{ gap: 6 }}
        >
          {words.map((w, i) => {
            const on = i >= word && i <= wordEnd;
            return (
              <Text
                key={`${i} ${w}`}
                onLayout={(e) => (offsets.current[i] = e.nativeEvent.layout.x)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: 6,
                  overflow: "hidden",
                  fontWeight: "600",
                  backgroundColor: on ? c.accent : c.bg,
                  color: on ? c.onAccent : c.muted,
                }}
              >
                {w}
              </Text>
            );
          })}
        </ScrollView>
      ) : null}
      {caption ? (
        <View
          style={[
            backdrop,
            {
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            },
          ]}
        >
          <Text accessibilityLiveRegion="polite" style={{ color: c.ink, fontSize: 17, flexShrink: 1 }}>
            {caption}
          </Text>
          {micSettingsPrompt ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("Abrir ajustes")}
              onPress={openDeviceSettings}
              style={{
                minHeight: 36,
                justifyContent: "center",
                paddingHorizontal: 12,
                borderRadius: 10,
                backgroundColor: c.accent,
              }}
            >
              <Text style={[label, { color: c.onAccent }]}>{t("Abrir ajustes")}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {log.length ? (
        <Text selectable style={[small, backdrop]}>
          {log.slice(-6).join("\n")}
        </Text>
      ) : null}
      <View style={{ backgroundColor: c.surface, gap: 6, paddingBottom: 8 }}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={[flat, { flex: 1, flexDirection: "row", padding: 4, borderRadius: 14 }]}>
            <TextInput
              accessibilityLabel={t("Texto")}
              placeholder={t("Escribe una frase")}
              placeholderTextColor={c.muted}
              value={text}
              onChangeText={setText}
              onSubmitEditing={() => say(text)}
              returnKeyType="send"
              autoCorrect={false}
              style={{ flex: 1, minWidth: 0, paddingHorizontal: 10, fontSize: 16, color: c.ink }}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("Señar")}
              onPress={() => say(text)}
              style={{
                justifyContent: "center",
                paddingHorizontal: 14,
                minHeight: 44,
                borderRadius: 10,
                backgroundColor: c.accent,
              }}
            >
              <Icon name="send" color={c.onAccent} />
            </Pressable>
          </View>
          {canListen() && scene && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t(status ? "Detener" : "Hablar")}
              onPress={dictate}
              style={{
                width: 56,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 14,
                backgroundColor: status ? "#dc2626" : c.mic,
              }}
            >
              <Icon name={status ? "stop" : "mic"} color={status ? "#fff" : c.bg} size={24} />
            </Pressable>
          )}
        </View>
        {web && canListen() ? (
          <Text style={small}>{t("Al hablar, tu navegador puede enviar el audio a sus servidores.")}</Text>
        ) : null}
      </View>
    </View>
  );

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.surface }}>
        <StatusBar style="auto" />
        <KeyboardAvoidingView behavior={web ? undefined : "padding"} style={{ flex: 1 }}>
          <View
            style={{ flex: 1 }}
            onLayout={({ nativeEvent }) => {
              const { height } = nativeEvent.layout;
              setHeights((h) => ({ ...h, stage: height }));
            }}
          >
            <View
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: 0,
                right: 0,
                opacity: appMode === "text-to-sign" ? 1 : 0,
                pointerEvents: appMode === "text-to-sign" ? "auto" : "none",
              }}
              {...drag.panHandlers}
            >
              {canvas}
            </View>
            {appMode === "sign-to-text" && (
              <SignReaderView
                bind={scene?.bind}
                lang={lang}
                topOffset={headerHeight}
                onUseText={(value, signs) => {
                  setAppMode("text-to-sign");
                  setText(value);
                  say(value, signs);
                }}
              />
            )}
            {appMode === "text-to-sign" && !scene && (
              <Text style={[label, { position: "absolute", alignSelf: "center", top: "45%" }]}>
                {t(failed || "Cargando…")}
              </Text>
            )}
            <View pointerEvents="box-none" style={{ flex: 1, justifyContent: "space-between", zIndex: 20 }}>
              {top}
              {appMode === "text-to-sign" ? bottom : null}
            </View>
          </View>
        </KeyboardAvoidingView>
        <Modal visible={!!menu} transparent animationType="fade" onRequestClose={() => setMenu(undefined)}>
          <Pressable accessibilityLabel={t("Cerrar")} style={{ flex: 1 }} onPress={() => setMenu(undefined)}>
            {menu && (
              <View
                style={[
                  popover,
                  {
                    position: "absolute",
                    width: 170,
                    left: Math.max(8, Math.min(menu.x - 85, window.width - 178)),
                    top: Math.max(8, Math.min(menu.y + 20, window.height - menu.options.length * 44 - 24)),
                    padding: 4,
                    borderRadius: 14,
                  },
                ]}
              >
                {menu.options.map((option) => (
                  <Pressable
                    key={option.title}
                    accessibilityRole="button"
                    accessibilityState={{ selected: option.on }}
                    onPress={() => {
                      option.pick();
                      setMenu(undefined);
                    }}
                    style={{
                      minHeight: 44,
                      justifyContent: "center",
                      paddingHorizontal: 12,
                      borderRadius: 10,
                      backgroundColor: option.on ? c.surface : "transparent",
                    }}
                  >
                    <Text style={label}>{option.title}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </Pressable>
        </Modal>
        <Modal visible={settings} transparent animationType="fade" onRequestClose={() => setSettings(false)}>
          <View style={{ flex: 1, justifyContent: "center", padding: 16 }}>
            <Pressable
              accessibilityLabel={t("Cerrar ajustes")}
              onPress={() => setSettings(false)}
              style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, backgroundColor: "rgba(0,0,0,0.5)" }}
            />
            <View
              style={{
                width: "100%",
                maxWidth: 360,
                alignSelf: "center",
                gap: 12,
                padding: 16,
                borderRadius: 18,
                backgroundColor: c.surface,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text accessibilityRole="header" style={[label, { fontSize: 16 }]}>
                  {t("Ajustes")}
                </Text>
                {chip(t("Cerrar"), false, () => setSettings(false), "close", "close")}
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                <Text style={[small, { width: "100%" }]}>{t("Persona")}</Text>
                {FACES.map(([id, title]) => chip(t(title), face === id, () => setFace(id), id))}
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {chip(t("Voz alta"), aloud, () => {
                  if (aloud) stopOwned("app");
                  setAloud(!aloud);
                })}
                {/* Closes afterwards, so the "copied" notice is not hidden behind this. */}
                {chip(
                  sharing.trim() ? `${t("Compartir")} «${shared(sharing, lang).word}»` : t("Compartir"),
                  false,
                  () => void share().finally(() => setSettings(false)),
                )}
                {reportTarget
                  ? chip(
                      t("Reportar error"),
                      false,
                      () => {
                        setSettings(false);
                        openReport();
                      },
                      "settings-report",
                      "flag",
                    )
                  : null}
              </View>
            </View>
          </View>
        </Modal>
        <Modal
          visible={!!reportSnapshot}
          transparent
          animationType="fade"
          onRequestClose={() => setReportSnapshot(undefined)}
        >
          <View style={{ flex: 1, justifyContent: "center", padding: 16 }}>
            <Pressable
              accessibilityLabel={t("Cerrar")}
              onPress={() => setReportSnapshot(undefined)}
              style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, backgroundColor: "rgba(0,0,0,0.5)" }}
            />
            <View
              style={{
                width: "100%",
                maxWidth: 380,
                alignSelf: "center",
                gap: 12,
                padding: 16,
                borderRadius: 18,
                backgroundColor: c.surface,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text accessibilityRole="header" style={[label, { fontSize: 16 }]}>
                  {t("Reportar error")}
                </Text>
                {chip(t("Cerrar"), false, () => setReportSnapshot(undefined), "close-report", "close")}
              </View>
              <Text style={[label, { fontSize: 15 }]}>
                «{reportSnapshot?.gloss ?? ""}» · {(reportSnapshot?.lang ?? lang).toUpperCase()}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {INACCURACY_REASONS.map((item) =>
                  chip(t(item.label), reportReason === item.id, () => setReportReason(item.id), `reason-${item.id}`),
                )}
              </View>
              <TextInput
                accessibilityLabel={t("Nota (opcional)")}
                placeholder={t("Nota (opcional)")}
                placeholderTextColor={c.muted}
                value={reportNote}
                onChangeText={setReportNote}
                maxLength={500}
                multiline
                style={[
                  flat,
                  {
                    minHeight: 72,
                    borderRadius: 12,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    fontSize: 14,
                    color: c.ink,
                    textAlignVertical: "top",
                  },
                ]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("Enviar")}
                disabled={reporting}
                onPress={() => void sendReport()}
                style={{
                  minHeight: 44,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 12,
                  backgroundColor: c.accent,
                  opacity: reporting ? 0.6 : 1,
                }}
              >
                <Text style={[label, { color: c.onAccent }]}>{t("Enviar")}</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
        <DictionaryModal
          visible={dictionary}
          lang={lang}
          dark={dark}
          palette={c}
          onClose={() => setDictionary(false)}
          onPick={(picked) => {
            setAppMode("text-to-sign");
            if (typeof picked === "string") setText(picked);
            say(picked);
          }}
        />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

/** ?sheet renders every sign's first frame side by side, for review. It takes over the page. */
async function renderSheet(scene: Scene, lang: LanguageId) {
  const { letters, words } = languages[lang];
  // ?sheet&only=food|letters|numbers reviews one group; ?sheet&words=hola,gracias filters specific signs.
  const onlyKey = params.get("only");
  const pickedWords = params
    .get("words")
    ?.split(",")
    .map((w) => normalize(w.trim()))
    .filter(Boolean);
  const picked = pickedWords?.length
    ? pickedWords.map((w) => words[w] ?? letters[w]).filter((s): s is Sign => Boolean(s))
    : onlyKey === "flagged"
      ? listInternalFlags(lang)
          .map((f) => words[f.key] ?? letters[f.key])
          .filter((s): s is Sign => Boolean(s))
      : onlyKey === "letters"
        ? Object.values(letters)
        : onlyKey === "numbers"
          ? [
              "1",
              "2",
              "3",
              "4",
              "5",
              "6",
              "7",
              "8",
              "9",
              "10",
              "11",
              "12",
              "13",
              "14",
              "15",
              "16",
              "17",
              "18",
              "19",
              "20",
              "30",
              "40",
              "50",
              "60",
              "70",
              "80",
              "90",
              "100",
              "200",
              "300",
              "400",
              "500",
              "600",
              "700",
              "800",
              "900",
              "1000",
            ]
              .map((k) => words[k])
              .filter((s): s is Sign => Boolean(s))
          : groups[onlyKey as keyof typeof groups];
  const signs = new Set(picked ?? [...Object.values(letters), ...Object.values(words)]);
  const stripRaw = params.get("strip");
  const stripCount = stripRaw ? Math.max(2, Math.min(8, Number(stripRaw) || 4)) : 0;
  const view = params.get("view") as Angle | null;
  const canvas = document.querySelector("canvas")!;
  scene.setFace(params.get("face") === "female" ? "female" : "male", lang);
  if (view && view in VIEWS) scene.look(view);
  const sheet = document.createElement("div");
  sheet.style.cssText = stripCount
    ? "font-family:Inter,-apple-system,Helvetica,Arial,sans-serif;display:flex;flex-direction:column;gap:8px;padding:8px;color-scheme:light dark;background:light-dark(#fff,#0b0f17);color:light-dark(#0f172a,#f1f5f9)"
    : "font-family:Inter,-apple-system,Helvetica,Arial,sans-serif;display:grid;grid-template-columns:repeat(7,1fr);gap:4px;padding:4px;color-scheme:light dark;background:light-dark(#fff,#0b0f17);color:light-dark(#0f172a,#f1f5f9)";
  for (const sign of signs) {
    const steps = figureTimeline(scene.bind, [{ kind: "sign", sign, text: sign.gloss }]);
    const closeUp = /^(.|\d+)$/u.test(sign.gloss) && !params.has("body");
    const flagged = isInternallyFlagged(lang, sign.gloss);
    const makeBadge = () => {
      if (!flagged) return null;
      const badge = document.createElement("span");
      badge.style.cssText =
        "display:inline-block;margin-left:6px;padding:1px 6px;border-radius:999px;background:#dc2626;color:#fff;font-size:0.65rem;vertical-align:middle";
      badge.textContent = `FLAGGED${flagged.count > 1 ? ` ×${flagged.count}` : ""}`;
      return badge;
    };
    if (stripCount) {
      const row = document.createElement("section");
      row.style.cssText = `display:grid;grid-template-columns:120px repeat(${stripCount},1fr);gap:4px;align-items:center`;
      const label = document.createElement("div");
      label.style.cssText = "font-weight:700;font-size:0.95rem;padding:4px;word-break:break-word";
      label.textContent = `${sign.gloss} (${steps.length}f)`;
      const badge = makeBadge();
      if (badge) label.append(badge);
      row.append(label);
      const total = duration(steps);
      const startMs = steps[0]!.travel;
      const endMs = Math.max(startMs, total - steps.at(-1)!.hold);
      const span = endMs - startMs;
      const count = steps.length > 1 ? stripCount : 1;
      for (let i = 0; i < count; i++) {
        const at = count === 1 ? startMs : startMs + (span * i) / (count - 1);
        await new Promise(requestAnimationFrame);
        scene.render(sampleFigure(steps, at)!, closeUp);
        const figure = document.createElement("figure");
        figure.style.cssText = "margin:0;position:relative";
        figure.innerHTML = `<img style="display:block;width:100%" src="${canvas.toDataURL()}" alt="${sign.gloss} #${i + 1}"><figcaption style="position:absolute;top:2px;left:6px;font-weight:600;font-size:0.75rem;opacity:0.8">${Math.round(at - startMs)}ms</figcaption>`;
        row.append(figure);
      }
      sheet.append(row);
      continue;
    }
    // The renderer poses skinned meshes once per frame.
    await new Promise(requestAnimationFrame);
    // Letters and numbers are about the handshape; words are about where the hands go.
    scene.render(sampleFigure(steps, 0)!, closeUp);
    const figure = document.createElement("figure");
    figure.style.cssText = "margin:0;position:relative";
    figure.innerHTML = `<img style="display:block;width:100%" src="${canvas.toDataURL()}" alt="${sign.gloss}"><figcaption style="position:absolute;top:4px;left:8px;font-weight:700;font-size:1.25rem">${sign.gloss}${steps.length > 1 ? " ↝" : ""}</figcaption>`;
    const badge = makeBadge();
    if (badge) figure.querySelector("figcaption")?.append(badge);
    sheet.append(figure);
  }
  document.head.querySelector("#expo-reset")?.remove();
  document.body.replaceChildren(sheet);
}
