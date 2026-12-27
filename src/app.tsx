import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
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
import { duration, signStates, timeline, type Step } from "./core/timeline";
import { translate } from "./core/translate";
import { languages, type LanguageId } from "./languages";
import { groups } from "./languages/words";
import { loadModels } from "./models";
import { clearBody, sampleFigure } from "./render/figure";
import { createSignerScene, VIEWS, type Surface, type View as Angle } from "./render/scene";
import { canListen, listen, type Status } from "./speech";
import { Stage } from "./stage";

const SITE = "https://ensenas.cesargdm.com";
const web = Platform.OS === "web";
const params = new URLSearchParams(web ? location.search : "");

const palettes = {
  light: { bg: "#fff", surface: "#edf2f7", ink: "#0f172a", muted: "#475569", accent: "#1d4ed8", onAccent: "#fff", mic: "#0f766e" },
  dark: { bg: "#0b0f17", surface: "#172033", ink: "#f1f5f9", muted: "#a8b4c7", accent: "#f59e0b", onAccent: "#0b0f17", mic: "#34d399" },
};

const STATUS: Record<Status, string> = {
  connecting: "Conectando…",
  ready: "Escuchando",
  speech: "Oigo tu voz…",
  downloading: "Descargando el dictado…",
};

const PROBLEMS: Record<string, string> = {
  tap: "Toca el micrófono otra vez para activar el dictado.",
  "not-allowed": "Permite el micrófono para hablar.",
  network: "No se pudo dictar. Revisa tu conexión o prueba en Chrome o Safari.",
  deaf: "Este navegador te oye pero no escribe nada. Prueba en Chrome o Safari.",
  aborted: "El dictado se cierra solo. Cierra otras pestañas que usen el micrófono o prueba en Chrome o Safari.",
};

/** The words as typed or heard, matching the timeline's word numbers. */
const split = (text: string) => text.normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? [];

type Scene = Awaited<ReturnType<typeof createSignerScene>>;

export function App() {
  const c = palettes[useColorScheme() === "dark" ? "dark" : "light"];
  const wide = useWindowDimensions().width >= 960;

  const [lang, setLang] = useState<LanguageId>(params.get("lang") === "asl" ? "asl" : "lsm");
  const [face, setFace] = useState(params.get("face") === "female" ? "female" : "male");
  const [angle, setAngle] = useState<Angle>((params.get("view") ?? "") in VIEWS ? (params.get("view") as Angle) : "front");
  const [speed, setSpeed] = useState(1);
  const [closeUp, setCloseUp] = useState(params.has("close"));
  const [aloud, setAloud] = useState(false);
  const [text, setText] = useState("");
  const [words, setWords] = useState<string[]>([]);
  const [now, setNow] = useState("");
  const [word, setWord] = useState(-1);
  const [status, setStatus] = useState<Status>();
  const [caption, setCaption] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [dictionary, setDictionary] = useState(false);
  const [scene, setScene] = useState<Scene>();
  const [failed, setFailed] = useState("");

  // The frame loop and the speech callbacks outlive renders, so they read the latest values here.
  const player = useRef({ steps: [] as Step[], time: 0 });
  const live = useRef({ speed, closeUp, aloud, lang });
  live.current = { speed, closeUp, aloud, lang };
  const stop = useRef<() => void>(undefined);
  const count = useRef(0);

  const speak = (phrase: string) => {
    // Not while dictating, or the app would hear itself.
    if (!live.current.aloud || stop.current) return;
    void Voice.stop();
    Voice.speak(phrase, { language: live.current.lang === "asl" ? "en-US" : "es-MX" });
  };

  const show = (next: string[]) => {
    count.current = next.length;
    setWords(next);
  };

  const say = (phrase: string) => {
    if (!scene) return;
    player.current = { steps: timeline(scene.bind, translate(phrase, languages[live.current.lang])), time: 0 };
    setWord(-1);
    setCaption("");
    show(split(phrase));
    speak(phrase);
  };

  /** Signing is slower than speech, so new phrases wait their turn. */
  const queue = (phrase: string) => {
    if (!scene) return;
    const next = timeline(scene.bind, translate(phrase, languages[live.current.lang]));
    if (!next.length) return;
    const playing = player.current;
    if (playing.time >= duration(playing.steps)) {
      playing.steps = playing.steps.slice(-1).map((step) => ({ ...step, word: -1 }));
      playing.time = duration(playing.steps);
      count.current = 0;
      setWords([]);
    }
    const offset = count.current;
    playing.steps.push(...next.map((step) => ({ ...step, word: step.word + offset })));
    count.current += split(phrase).length;
    setWords((shown) => [...shown.slice(0, offset), ...split(phrase)]);
  };

  const dictate = () => {
    if (stop.current) return stop.current();
    void Voice.stop();
    setCaption("");
    setStatus("connecting");
    stop.current = listen(live.current.lang === "asl" ? "en-US" : "es-MX", {
      heard(phrase, final) {
        setCaption(phrase);
        if (final) queue(phrase);
      },
      status: setStatus,
      // ?debug shows what the recognizer reports.
      log: params.has("debug") ? (line) => setLog((lines) => [...lines.slice(-20), line]) : undefined,
      stopped(error) {
        stop.current = undefined;
        setStatus(undefined);
        if (error) setCaption(PROBLEMS[error] ?? "No se pudo usar el micrófono.");
      },
    });
  };

  const onSurface = (surface: Surface) => {
    loadModels()
      .then((models) => createSignerScene(surface, models))
      .then(setScene)
      .catch((error) => {
        console.error(error);
        setFailed("No se pudo mostrar la persona 3D en este dispositivo.");
      });
  };

  useEffect(() => {
    // Everything is kept on the device after the first visit. The dev server has no worker.
    if (web && !__DEV__) void navigator.serviceWorker?.register("/sw.js");
  }, []);

  useEffect(() => {
    if (!scene) return;
    if (web && params.has("sheet")) return void renderSheet(scene, lang);
    say(params.get("text") ?? "hola");
    let last = performance.now();
    let frame = requestAnimationFrame(function draw(at: number) {
      const playing = player.current;
      playing.time += Math.max(0, at - last) * live.current.speed;
      last = at;
      const current = sampleFigure(playing.steps, Math.min(playing.time, duration(playing.steps)));
      if (current) {
        scene.render(current.state, live.current.closeUp);
        setNow(current.label);
        setWord(current.word);
      }
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, [scene]);

  useEffect(() => scene?.setFace(face), [scene, face]);
  useEffect(() => scene?.look(angle), [scene, angle]);

  const drag = useMemo(() => {
    let x = 0;
    let y = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => (x = y = 0),
      onPanResponderMove: (_, g) => {
        scene?.orbit(g.dx - x, g.dy - y);
        x = g.dx;
        y = g.dy;
      },
    });
  }, [scene]);

  const signs = useMemo(() => {
    const { letters, words } = languages[lang];
    const numbers = Object.keys(words).filter((w) => /^\d+$/.test(w));
    const spelled = new Set(Object.values(words).filter((s) => !/^\d+$/.test(s.gloss)).map((s) => s.gloss));
    return [
      ["Palabras", [...spelled].sort((a, b) => a.localeCompare(b, "es"))],
      ["Números", numbers],
      ["Letras", Object.keys(letters).sort((a, b) => a.localeCompare(b, "es"))],
    ] as const;
  }, [lang]);

  const label: TextStyle = { color: c.ink, fontSize: 13, fontWeight: "700" };
  const small: TextStyle = { color: c.muted, fontSize: 12 };

  const chip = (title: string, on: boolean, press: () => void, key = title) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={press}
      style={{ minHeight: 40, minWidth: 40, justifyContent: "center", alignItems: "center", paddingHorizontal: 10, borderRadius: 10, backgroundColor: on ? c.ink : c.surface }}
    >
      <Text style={[label, on && { color: c.bg }]}>{title}</Text>
    </Pressable>
  );

  const row = (title: string, children: ReactNode) => (
    <View style={{ gap: 4 }}>
      <Text style={small}>{title}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{children}</View>
    </View>
  );

  const keys = (
    <View style={{ gap: 6 }}>
      {signs.map(([title, names]) =>
        names.length ? (
          <View key={title}>
            {row(
              title,
              names.map((name) =>
                chip(name.toUpperCase(), false, () => {
                  setDictionary(false);
                  say(name);
                }, name),
              ),
            )}
          </View>
        ) : null,
      )}
    </View>
  );

  const link = (title: string, url: string) => (
    <Text accessibilityRole="link" onPress={() => void Linking.openURL(url)} style={small}>
      {title}
    </Text>
  );

  const header = (
    <View style={{ gap: 8, paddingHorizontal: 14, paddingVertical: 8 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text accessibilityRole="header" style={{ color: c.ink, fontSize: 20, fontWeight: "800" }}>
          En Señas
        </Text>
        <View style={{ flexDirection: "row", gap: 4 }}>
          {(["lsm", "asl"] as const).map((id) =>
            chip(id.toUpperCase(), lang === id, () => {
              stop.current?.();
              live.current.lang = id;
              setLang(id);
              say(text || "a");
            }),
          )}
        </View>
      </View>
      <Text style={[small, { backgroundColor: c.surface, borderLeftWidth: 3, borderLeftColor: c.accent, paddingHorizontal: 10, paddingVertical: 6 }]}>
        Ninguna seña ha sido revisada por personas sordas. No sustituye a una persona intérprete.
      </Text>
    </View>
  );

  const stage = (
    <View style={[{ backgroundColor: c.surface }, wide ? { flex: 1 } : { flex: 1, minHeight: 240 }]}>
      <View style={{ flex: 1 }} {...drag.panHandlers}>
        <Stage onSurface={onSurface} style={{ flex: 1 }} />
      </View>
      {!scene && <Text style={[label, { position: "absolute", alignSelf: "center", top: "45%" }]}>{failed || "Cargando…"}</Text>}
    </View>
  );

  const ticker = (
    <View style={{ gap: 6, paddingHorizontal: 14, paddingTop: 8 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text accessibilityLiveRegion="polite" style={{ color: c.ink, fontSize: 30, fontWeight: "800", minHeight: 38 }}>
          {now}
        </Text>
        {status && (
          <Text style={{ color: c.bg, backgroundColor: c.mic, borderRadius: 999, overflow: "hidden", paddingHorizontal: 10, paddingVertical: 4, fontSize: 12, fontWeight: "700" }}>
            {STATUS[status]}
          </Text>
        )}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, minHeight: 28 }} contentContainerStyle={{ gap: 6 }}>
        {words.map((w, i) => (
          <Text
            key={`${i} ${w}`}
            style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, overflow: "hidden", fontWeight: "600", backgroundColor: i === word ? c.accent : c.surface, color: i === word ? c.onAccent : c.muted }}
          >
            {w}
          </Text>
        ))}
      </ScrollView>
      {caption ? (
        <Text accessibilityLiveRegion="polite" style={{ color: c.ink, fontSize: 17 }}>
          {caption}
        </Text>
      ) : null}
      {log.length ? <Text selectable style={small}>{log.join("\n")}</Text> : null}
    </View>
  );

  const form = (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <View style={{ flex: 1, flexDirection: "row", padding: 4, borderRadius: 12, backgroundColor: c.surface }}>
        <TextInput
          accessibilityLabel="Texto"
          placeholder="Escribe una palabra o número"
          placeholderTextColor={c.muted}
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => say(text)}
          returnKeyType="send"
          autoCorrect={false}
          style={{ flex: 1, minWidth: 0, paddingHorizontal: 10, fontSize: 16, color: c.ink }}
        />
        <Pressable accessibilityRole="button" onPress={() => say(text)} style={{ justifyContent: "center", paddingHorizontal: 14, minHeight: 44, borderRadius: 10, backgroundColor: c.accent }}>
          <Text style={[label, { color: c.onAccent }]}>Señar</Text>
        </Pressable>
      </View>
      {canListen() && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={status ? "Detener" : "Hablar"}
          onPress={dictate}
          style={{ width: 64, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: status ? "#dc2626" : c.mic }}
        >
          <Text style={[label, { color: status ? "#fff" : c.bg }]}>{status ? "Parar" : "Hablar"}</Text>
        </Pressable>
      )}
    </View>
  );

  const controls = (
    <>
      {web && canListen() ? <Text style={small}>Al hablar, tu navegador puede enviar el audio a sus servidores.</Text> : null}
      {row(
        "Vista",
        ([["front", "De frente"], ["quarter", "Tres cuartos"], ["side", "De lado"], ["own", "Como señante"]] as const).map(([id, title]) =>
          chip(title, angle === id, () => {
            setAngle(id);
            scene?.look(id);
          }),
        ),
      )}
      {row("Rostro", [chip("Masculino", face === "male", () => setFace("male")), chip("Femenino", face === "female", () => setFace("female"))])}
      {row("Velocidad", [0.25, 0.5, 0.75, 1, 1.25, 1.5].map((s) => chip(`${s}×`, speed === s, () => setSpeed(s))))}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {chip("Acercar mano", closeUp, () => setCloseUp(!closeUp))}
        {chip("Leer en voz alta", aloud, () => {
          if (aloud) void Voice.stop();
          setAloud(!aloud);
        })}
      </View>
    </>
  );

  const footer = (
    <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 16, paddingVertical: 8 }}>
      {link("Código en GitHub", "https://github.com/cesargdm/text-to-sign")}
      {link("Solo uso no comercial", "https://polyformproject.org/licenses/noncommercial/1.0.0")}
      {link("Licencias de terceros", `${SITE}/third-party-licenses.txt`)}
    </View>
  );

  // The sheet needs a square canvas and nothing else.
  if (web && params.has("sheet")) return <View style={{ width: 300, height: 300 }}>{stage}</View>;

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
        <StatusBar style="auto" />
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, flexDirection: wide ? "row" : "column" }}>
          {!wide && header}
          <View style={wide ? { flex: 1.4 } : { flex: 1.3 }}>
            {stage}
            {ticker}
          </View>
          <View style={{ flex: 1 }}>
            {wide && header}
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingHorizontal: 14, paddingVertical: 8 }}>
              {form}
              {controls}
              {wide ? keys : chip("Letras, números y palabras", true, () => setDictionary(true))}
              {footer}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
        <Modal visible={dictionary} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setDictionary(false)}>
          <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={{ gap: 12, padding: 16 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={[label, { fontSize: 16 }]}>Señas disponibles</Text>
              {chip("Cerrar", false, () => setDictionary(false))}
            </View>
            {keys}
          </ScrollView>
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
    scene.render(clearBody(states[0]!), /^(.|\d+)$/u.test(sign.gloss));
    const figure = document.createElement("figure");
    figure.style.cssText = "margin:0;position:relative";
    figure.innerHTML = `<img style="display:block;width:100%" src="${canvas.toDataURL()}" alt="${sign.gloss}"><figcaption style="position:absolute;top:4px;left:8px;font-weight:700;font-size:1.25rem">${sign.gloss}${states.length > 1 ? " ↝" : ""}</figcaption>`;
    sheet.append(figure);
  }
  document.head.querySelector("#expo-reset")?.remove();
  document.body.replaceChildren(sheet);
}
