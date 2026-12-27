import { useEffect, useMemo, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  SectionList,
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
import * as Voice from "expo-speech";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { duration, signStates, type Step } from "./core/timeline";
import { translator } from "./i18n";
import { Icon, type IconName } from "./icon";
import { PHRASES } from "./phrases";
import { searchKey } from "./settle";
import { shared } from "./share";
import type { Sign } from "./core/types";
import { planPhrase } from "./core/phrase";
import { languages, type LanguageId } from "./languages";
import { groups } from "./languages/words";
import { loadModels } from "./models";
import { fitPose } from "./render/contacts";
import { clearBody, figureTimeline, sampleFigure } from "./render/figure";
import { setupReader } from "./reader/dialog";
import { createSignerScene, VIEWS, type Surface, type View as Angle } from "./render/scene";
import { canListen, listen, type Status } from "./speech";
import { Stage } from "./stage";

const SITE = "https://ensenas.cesargdm.com";
const web = Platform.OS === "web";
const params = new URLSearchParams(web ? location.search : "");
/** Choices kept between visits. The address still wins over them. */
const saved: { lang?: string; face?: string; speed?: number } = (() => {
  try {
    return JSON.parse((web && localStorage.getItem("ensenas")) || "{}") ?? {};
  } catch {
    return {};
  }
})();

const palettes = {
  light: { bg: "#ffffff", surface: "#edf2f7", ink: "#0f172a", muted: "#475569", accent: "#1d4ed8", onAccent: "#fff", mic: "#0f766e" },
  dark: { bg: "#0b0f17", surface: "#172033", ink: "#f1f5f9", muted: "#a8b4c7", accent: "#f59e0b", onAccent: "#0b0f17", mic: "#34d399" },
};

const ANGLES = [["front", "De frente"], ["quarter", "Tres cuartos"], ["side", "De lado"], ["own", "Como señante"]] as const;
const FACES = [["male", "Masculino"], ["female", "Femenino"]] as const;
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5].map((s) => [s, `${s}×`] as const);
const LANGUAGES = [["lsm", "LSM"], ["asl", "ASL"]] as const;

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
  network: web ? "No se pudo dictar. Revisa tu conexión o prueba en Chrome o Safari." : "No se pudo dictar. Revisa tu conexión.",
  deaf: "Este navegador te oye pero no escribe nada. Prueba en Chrome o Safari.",
  aborted: web ? "El dictado se cierra solo. Cierra otras pestañas que usen el micrófono o prueba en Chrome o Safari." : "El dictado se cierra solo. Cierra otras apps que usen el micrófono.",
};

type Scene = Awaited<ReturnType<typeof createSignerScene>>;

export function App() {
  const c = palettes[useColorScheme() === "dark" ? "dark" : "light"];
  const window = useWindowDimensions();

  // A first visit in English starts with ASL.
  const [lang, setLang] = useState<LanguageId>(
    (params.get("lang") ?? saved.lang ?? ((web ? navigator.language : Intl.DateTimeFormat().resolvedOptions().locale).startsWith("en") ? "asl" : "lsm")) === "asl" ? "asl" : "lsm",
  );
  const t = translator(lang);
  const [face, setFace] = useState((params.get("face") ?? saved.face) === "female" ? "female" : "male");
  const [angle, setAngle] = useState<Angle>((params.get("view") ?? "") in VIEWS ? (params.get("view") as Angle) : "front");
  const [speed, setSpeed] = useState(SPEEDS.find(([s]) => s === saved.speed)?.[0] ?? 1);
  const [closeUp, setCloseUp] = useState(params.has("close"));
  const [aloud, setAloud] = useState(false);
  const [text, setText] = useState(params.get("text") ?? "");
  const [words, setWords] = useState<string[]>([]);
  const [now, setNow] = useState("");
  const [word, setWord] = useState(-1);
  const [wordEnd, setWordEnd] = useState(-1);
  const [status, setStatus] = useState<Status>();
  const [caption, setCaption] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [dictionary, setDictionary] = useState(false);
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<Menu>();
  const [settings, setSettings] = useState(false);
  const [heights, setHeights] = useState({ stage: 0, top: 0, bottom: 0 });
  const [scene, setScene] = useState<Scene>();
  const [failed, setFailed] = useState("");

  // The frame loop and the speech callbacks outlive renders, so they read the latest values here.
  const player = useRef({ steps: [] as Step[], time: 0, total: 0, dirty: true });
  const live = useRef({ speed, closeUp, aloud, lang });
  live.current = { speed, closeUp, aloud, lang };
  const openReader = useRef<() => void>(undefined);
  const stop = useRef<() => void>(undefined);
  const count = useRef(0);
  const strip = useRef<ScrollViewInstance>(null);
  const offsets = useRef<number[]>([]);

  const speak = (phrase: string, asked = false) => {
    // Not while dictating, or the app would hear itself.
    if (!(asked || live.current.aloud) || stop.current) return;
    void Voice.stop();
    Voice.speak(phrase, { language: live.current.lang === "asl" ? "en-US" : "es-MX" });
  };

  const show = (next: string[]) => {
    count.current = next.length;
    setWords(next);
  };

  const say = (phrase: string | Sign) => {
    if (!scene) return;
    const plan = planPhrase(phrase, languages[live.current.lang]);
    const steps = figureTimeline(scene.bind, plan.tokens);
    player.current = { steps, time: 0, total: duration(steps), dirty: true };
    setWord(-1);
    setWordEnd(-1);
    setCaption("");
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
    if (playing.time >= playing.total) {
      playing.steps = playing.steps.slice(-1).map((step) => ({ ...step, word: -1, wordEnd: -1 }));
      playing.total = duration(playing.steps);
      playing.time = playing.total;
      count.current = 0;
      setWords([]);
    }
    const offset = count.current;
    playing.steps.push(...next.map((step) => ({ ...step, word: step.word + offset, wordEnd: (step.wordEnd ?? step.word) + offset })));
    playing.total += duration(next);
    playing.dirty = true;
    count.current += plan.words.length;
    setWords((shown) => [...shown.slice(0, offset), ...plan.words]);
  };

  // The word being signed, or the last one signed.
  const sharing = words.slice(Math.max(0, word), wordEnd + 1).join(" ") || text;

  const share = async () => {
    const { title, query } = shared(sharing, lang);
    const url = `${SITE}/?${query}`;
    try {
      await Share.share(web ? { url, title, message: title } : { message: `${title}\n${url}` });
    } catch (error) {
      // Closing the share sheet is not a failure.
      if (!web || (error as Error).name === "AbortError") return;
      await navigator.clipboard?.writeText(url).then(
        () => setCaption(translator(live.current.lang)("Enlace copiado")),
        () => setCaption(url),
      );
    }
  };

  const dictate = () => {
    if (stop.current) return stop.current();
    void Voice.stop();
    setCaption("");
    setStatus("connecting");
    const end = listen(live.current.lang === "asl" ? "en-US" : "es-MX", {
      heard(phrase, final, previous) {
        setCaption(phrase);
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
        if (error) setCaption(translator(live.current.lang)(PROBLEMS[error] ?? "No se pudo usar el micrófono."));
      },
    });
    stop.current = end;
  };

  useEffect(() => {
    if (web) document.documentElement.lang = lang === "asl" ? "en" : "es-MX";
  }, [lang]);

  useEffect(() => {
    if (!web || !scene || params.has("sheet")) return;
    openReader.current = setupReader(
      scene.bind,
      () => live.current.lang,
      (value) => {
        setText(value);
        say(value);
      },
    );
  }, [scene]);

  const onSurface = (surface: Surface) => {
    loadModels(web && params.has("sheet"))
      .then(async ({ models, upgrade }) => {
        const scene = await createSignerScene(surface, models);
        setScene(scene);
        upgrade?.(async (finer) => {
          await scene.refine(finer);
          player.current.dirty = true;
        });
      })
      .catch((error) => {
        console.error(error);
        setFailed("No se pudo mostrar la persona 3D en este dispositivo.");
      });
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
    say(params.get("text") ?? (lang === "asl" ? "hello" : "hola"));
    let last = performance.now();
    let frame = requestAnimationFrame(function draw(at: number) {
      // Nothing to draw behind the camera reader.
      if (web && document.querySelector("dialog[open]")) {
        last = at;
        frame = requestAnimationFrame(draw);
        return;
      }
      const playing = player.current;
      const dt = Math.max(0, at - last);
      last = at;
      const active = playing.time < playing.total;
      if (active) playing.time = Math.min(playing.total, playing.time + dt * live.current.speed);
      if (active || playing.dirty) {
        playing.dirty = false;
        const current = sampleFigure(playing.steps, playing.time);
        if (current) {
          scene.render(current.state, live.current.closeUp);
          setNow(current.label);
          setWord(current.word);
          setWordEnd(current.wordEnd);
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
    scene?.setFace(face);
    player.current.dirty = true;
  }, [scene, face]);
  useEffect(() => {
    scene?.look(angle);
    player.current.dirty = true;
  }, [scene, angle]);
  useEffect(() => {
    player.current.dirty = true;
  }, [closeUp]);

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
        // A tap, not a drag: play the signs again from the start.
        if (moved < 8) Object.assign(player.current, { time: 0, dirty: true });
      },
    });
  }, [scene]);

  const entries = useMemo(() => {
    if (!dictionary) return [];
    const { letters, words } = languages[lang];
    // Synonyms and inflections find their sign too.
    const names = new Map<Sign, string[]>();
    for (const [name, sign] of Object.entries(words)) names.set(sign, [...(names.get(sign) ?? [sign.gloss]), name]);
    const numbers = Object.keys(words).filter(name => /^\d+$/.test(name)).map(name => ({ title: name, say: { ...words[name]!, gloss: name } as Sign, names: [name, ...names.get(words[name]!)!] }));
    const signs = (list: [Sign, string[]][]) =>
      list.map(([sign, all]) => ({ title: sign.gloss, say: sign, names: all })).sort((x, y) => x.title.localeCompare(y.title, "es"));
    return [
      { title: "Frases comunes", data: PHRASES[lang].map(phrase => ({ title: phrase, say: phrase as string | Sign, names: [phrase] })) },
      { title: "Palabras", data: signs([...names].filter(([sign]) => !/^\d+$/.test(sign.gloss))) },
      { title: "Números", data: numbers },
      { title: "Letras", data: signs(Object.values(letters).map(sign => [sign, [sign.gloss]])) },
    ].map(section => ({ ...section, data: section.data.map(item => ({ ...item, names: item.names.map(searchKey) })) }));
  }, [lang, dictionary]);

  const found = useMemo(() => {
    const wanted = searchKey(query);
    return entries
      .map(section => ({ ...section, data: section.data.filter(item => item.names.some(name => name.includes(wanted))) }))
      .filter(section => section.data.length);
  }, [entries, query]);

  const label: TextStyle = { color: c.ink, fontSize: 13, fontWeight: "700" };
  const small: TextStyle = { color: c.muted, fontSize: 12 };

  const float = { backgroundColor: c.bg, boxShadow: "0 1px 6px rgba(0,0,0,0.18)" };

  /** With an icon the title is only announced. */
  const chip = (title: string, on: boolean, press: (e: GestureResponderEvent) => void, key = title, icon?: IconName) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ selected: on }}
      onPress={press}
      style={[float, { minHeight: 40, minWidth: 40, justifyContent: "center", alignItems: "center", paddingHorizontal: icon ? 0 : 12, borderRadius: 20 }, on && { backgroundColor: c.ink }]}
    >
      {icon ? <Icon name={icon} color={on ? c.bg : c.ink} /> : <Text style={[label, on && { color: c.bg }]}>{title}</Text>}
    </Pressable>
  );

  function dropdown<T>(name: string, options: readonly (readonly [T, string])[], value: T, pick: (value: T) => void) {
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
        style={[float, { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, borderRadius: 20 }]}
      >
        <Text style={label}>{current}</Text>
        <Text style={small}>▾</Text>
      </Pressable>
    );
  }

  // See-through, so text stays readable where the figure passes behind it.
  const veil = { backgroundColor: `${c.bg}cc`, borderRadius: 999, overflow: "hidden", paddingHorizontal: 12 } as const;

  const link = (title: string, url: string) => (
    <Text accessibilityRole="link" onPress={() => void Linking.openURL(url)} style={small}>
      {title}
    </Text>
  );

  const canvas = <Stage onSurface={onSurface} style={{ flex: 1 }} />;

  // The sheet needs a square canvas and nothing else.
  if (web && params.has("sheet")) return <View style={{ width: 300, height: 300 }}>{canvas}</View>;

  const column = { width: "100%", maxWidth: 720, alignSelf: "center", paddingHorizontal: 12 } as const;

  const top = (
    <View
      pointerEvents="box-none"
      onLayout={({ nativeEvent }) => {
        const { height } = nativeEvent.layout;
        setHeights((h) => ({ ...h, top: height }));
      }}
      style={[column, { gap: 8, paddingTop: 8 }]}
    >
      <View pointerEvents="box-none" style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <Text accessibilityRole="header" style={[veil, { color: c.ink, fontSize: 22, fontWeight: "800", paddingVertical: 5 }]}>
          En Señas
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {dropdown(t("Lengua"), LANGUAGES, lang, (id) => {
            stop.current?.();
            // Cleared now so the phrase below can be read aloud.
            stop.current = undefined;
            setStatus(undefined);
            live.current.lang = id;
            setLang(id);
            say(text || "a");
          })}
          {chip(t("Señas"), false, () => {
            setQuery("");
            setDictionary(true);
          }, "signs", "signs")}
          {chip(t("Ajustes"), false, () => setSettings(true), "settings", "settings")}
        </View>
      </View>
      <View pointerEvents="box-none" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {dropdown(t("Vista"), ANGLES.map(([id, name]) => [id, t(name)] as const), angle, (id) => {
          setAngle(id);
          // Picking the current view again undoes a drag.
          scene?.look(id);
          player.current.dirty = true;
        })}
        {dropdown(t("Velocidad"), SPEEDS, speed, setSpeed)}
        {chip(t("Acercar mano"), closeUp, () => setCloseUp(!closeUp), "zoom", "zoom")}
      </View>
      <Text style={small}>{t("Ninguna seña ha sido revisada por personas sordas. No sustituye a una persona intérprete.")}</Text>
    </View>
  );

  const bottom = (
    <View
      pointerEvents="box-none"
      onLayout={({ nativeEvent }) => {
        const { height } = nativeEvent.layout;
        setHeights((h) => ({ ...h, bottom: height }));
      }}
      style={[column, { gap: 6, paddingBottom: 8 }]}
    >
      <View pointerEvents="box-none" style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" }}>
        <View pointerEvents="box-none" style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 }}>
          <Text accessibilityLiveRegion="polite" style={[{ color: c.ink, fontSize: 30, fontWeight: "800", minHeight: 40, flexShrink: 1 }, !!now && veil]}>
            {now}
          </Text>
          {!status && sharing.trim() ? chip(t("Pronunciar"), false, () => speak(sharing, true), "speaker", "speaker") : null}
        </View>
        {status && (
          <Text style={{ color: c.bg, backgroundColor: c.mic, borderRadius: 999, overflow: "hidden", paddingHorizontal: 10, paddingVertical: 4, fontSize: 12, fontWeight: "700" }}>
            {t(STATUS[status])}
          </Text>
        )}
      </View>
      <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, minHeight: 28 }} contentContainerStyle={{ gap: 6 }}>
        {words.map((w, i) => {
          const on = i >= word && i <= wordEnd;
          return (
            <Text
              key={`${i} ${w}`}
              onLayout={(e) => (offsets.current[i] = e.nativeEvent.layout.x)}
              style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, overflow: "hidden", fontWeight: "600", backgroundColor: on ? c.accent : c.bg, color: on ? c.onAccent : c.muted }}
            >
              {w}
            </Text>
          );
        })}
      </ScrollView>
      {caption ? (
        <Text accessibilityLiveRegion="polite" style={{ color: c.ink, fontSize: 17 }}>
          {caption}
        </Text>
      ) : null}
      {log.length ? <Text selectable style={small}>{log.slice(-6).join("\n")}</Text> : null}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={[float, { flex: 1, flexDirection: "row", padding: 4, borderRadius: 14 }]}>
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
          <Pressable accessibilityRole="button" accessibilityLabel={t("Señar")} onPress={() => say(text)} style={{ justifyContent: "center", paddingHorizontal: 14, minHeight: 44, borderRadius: 10, backgroundColor: c.accent }}>
            <Icon name="send" color={c.onAccent} />
          </Pressable>
        </View>
        {canListen() && scene && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(status ? "Detener" : "Hablar")}
            onPress={dictate}
            style={{ width: 56, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: status ? "#dc2626" : c.mic }}
          >
            <Icon name={status ? "stop" : "mic"} color={status ? "#fff" : c.bg} size={24} />
          </Pressable>
        )}
      </View>
      {web && canListen() ? <Text style={small}>{t("Al hablar, tu navegador puede enviar el audio a sus servidores.")}</Text> : null}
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
            <View style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }} {...drag.panHandlers}>
              {canvas}
            </View>
            {!scene && <Text style={[label, { position: "absolute", alignSelf: "center", top: "45%" }]}>{t(failed || "Cargando…")}</Text>}
            <View pointerEvents="box-none" style={{ flex: 1, justifyContent: "space-between" }}>
              {top}
              {bottom}
            </View>
          </View>
        </KeyboardAvoidingView>
        <Modal visible={!!menu} transparent animationType="fade" onRequestClose={() => setMenu(undefined)}>
          <Pressable accessibilityLabel={t("Cerrar")} style={{ flex: 1 }} onPress={() => setMenu(undefined)}>
            {menu && (
              <View
                style={[float, {
                  position: "absolute",
                  width: 170,
                  left: Math.max(8, Math.min(menu.x - 85, window.width - 178)),
                  top: Math.max(8, Math.min(menu.y + 20, window.height - menu.options.length * 44 - 24)),
                  padding: 4,
                  borderRadius: 14,
                }]}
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
                    style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 12, borderRadius: 10, backgroundColor: option.on ? c.surface : "transparent" }}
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
            <Pressable accessibilityLabel={t("Cerrar ajustes")} onPress={() => setSettings(false)} style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, backgroundColor: "rgba(0,0,0,0.5)" }} />
            <View style={{ width: "100%", maxWidth: 360, alignSelf: "center", gap: 12, padding: 16, borderRadius: 18, backgroundColor: c.surface }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text accessibilityRole="header" style={[label, { fontSize: 16 }]}>{t("Ajustes")}</Text>
                {chip(t("Cerrar"), false, () => setSettings(false), "close", "close")}
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                <Text style={[small, { width: "100%" }]}>{t("Persona")}</Text>
                {FACES.map(([id, title]) => chip(t(title), face === id, () => setFace(id), id))}
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {chip(t("Voz alta"), aloud, () => {
                  if (aloud) void Voice.stop();
                  setAloud(!aloud);
                })}
                {/* Closes afterwards, so the "copied" notice is not hidden behind this. */}
                {chip(sharing.trim() ? `${t("Compartir")} «${shared(sharing, lang).word}»` : t("Compartir"), false, () => void share().finally(() => setSettings(false)))}
                {web && scene &&
                  chip(t("Señas a texto · Beta"), false, () => {
                    setSettings(false);
                    stop.current?.();
                    openReader.current?.();
                  })}
              </View>
            </View>
          </View>
        </Modal>
        <Modal visible={dictionary} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setDictionary(false)}>
          <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
            <View style={[column, { gap: 10, paddingVertical: 12 }]}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={[label, { fontSize: 16 }]}>{t("Señas disponibles")}</Text>
                {chip(t("Cerrar"), false, () => setDictionary(false), "close", "close")}
              </View>
              <TextInput
                accessibilityLabel={t("Buscar")}
                placeholder={t("Buscar")}
                placeholderTextColor={c.muted}
                value={query}
                onChangeText={setQuery}
                autoCorrect={false}
                autoCapitalize="none"
                clearButtonMode="while-editing"
                inputMode="search"
                style={{ minHeight: 44, borderRadius: 12, paddingHorizontal: 14, fontSize: 16, color: c.ink, backgroundColor: c.surface }}
              />
            </View>
            <SectionList
              sections={found}
              keyExtractor={(item) => item.title}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={column}
              renderSectionHeader={({ section }) => (
                <Text accessibilityRole="header" style={[small, { fontWeight: "700", paddingVertical: 8, backgroundColor: c.bg }]}>
                  {t(section.title)}
                </Text>
              )}
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setDictionary(false);
                    if (typeof item.say === "string") setText(item.say);
                    say(item.say);
                  }}
                  style={({ pressed }) => [{ minHeight: 44, justifyContent: "center" }, pressed && { opacity: 0.5 }]}
                >
                  <Text style={{ color: c.ink, fontSize: 16 }}>{item.title}</Text>
                </Pressable>
              )}
              ListEmptyComponent={<Text style={small}>{t("Sin resultados")}</Text>}
              ListFooterComponent={
                <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 16, paddingVertical: 16 }}>
                  {link(t("Código en GitHub"), "https://github.com/cesargdm/text-to-sign")}
                  {link(t("Solo uso no comercial"), "https://polyformproject.org/licenses/noncommercial/1.0.0")}
                  {link(t("Licencias de terceros"), `${SITE}/third-party-licenses.txt`)}
                </View>
              }
            />
          </SafeAreaView>
        </Modal>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

/** ?sheet renders every sign's first frame side by side, for review. It takes over the page. */
async function renderSheet(scene: Scene, lang: LanguageId) {
  const { letters, words } = languages[lang];
  // ?sheet&only=food reviews one group of words.
  const only = groups[params.get("only") as keyof typeof groups];
  const signs = new Set(only ?? [...Object.values(letters), ...Object.values(words)]);
  const canvas = document.querySelector("canvas")!;
  scene.setFace(params.get("face") === "female" ? "female" : "male");
  const sheet = document.createElement("div");
  sheet.style.cssText = "font-family:Inter,-apple-system,Helvetica,Arial,sans-serif;display:grid;grid-template-columns:repeat(7,1fr);gap:4px;padding:4px;color-scheme:light dark;background:light-dark(#fff,#0b0f17);color:light-dark(#0f172a,#f1f5f9)";
  for (const sign of signs) {
    const states = signStates(scene.bind, sign);
    // The renderer poses skinned meshes once per frame.
    await new Promise(requestAnimationFrame);
    // Letters and numbers are about the handshape; words are about where the hands go.
    scene.render(clearBody(fitPose(states[0]!, sign.frames[0])), /^(.|\d+)$/u.test(sign.gloss));
    const figure = document.createElement("figure");
    figure.style.cssText = "margin:0;position:relative";
    figure.innerHTML = `<img style="display:block;width:100%" src="${canvas.toDataURL()}" alt="${sign.gloss}"><figcaption style="position:absolute;top:4px;left:8px;font-weight:700;font-size:1.25rem">${sign.gloss}${states.length > 1 ? " ↝" : ""}</figcaption>`;
    sheet.append(figure);
  }
  document.head.querySelector("#expo-reset")?.remove();
  document.body.replaceChildren(sheet);
}
