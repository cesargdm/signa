import { Platform } from "react-native";
import { ExpoSpeechRecognitionModule as Speech } from "expo-speech-recognition";
import { settler } from "./settle";
import type { Status } from "./speech";

export const canListen = () => Speech.isRecognitionAvailable();

/** Whether this phone can write down `lang` without a connection. */
async function onDevice(lang: string, log?: (line: string) => void) {
  if (!Speech.supportsOnDeviceRecognition()) return false;
  if (Platform.OS !== "android") return true;
  // Some Android phones can't answer this. The network recognizer still works on them.
  const supported = await Speech.getSupportedLocales({}).catch((error) => log?.(`locales ${error}`));
  if (!supported) return false;
  const { installedLocales } = supported;
  if (installedLocales.includes(lang)) return true;
  // Asks the system to fetch the language for next time; this session still uses the network.
  void Speech.androidTriggerOfflineModelDownload({ locale: lang }).catch((error) => log?.(`download ${error}`));
  return false;
}

/** Listens until stopped. Returns how to stop. */
export function listen(
  lang: string,
  on: {
    heard(text: string, final: boolean, previous?: string): void;
    stopped(error?: string): void;
    status?(status: Status): void;
    log?(line: string): void;
  },
): () => void {
  let wanted = true;
  let failed: string | undefined;
  let local = false;
  let began = 0;
  let quickEnds = 0;
  const words = settler((text, previous) => on.heard(text, true, previous));

  const start = () => {
    began = Date.now();
    on.status?.("connecting");
    on.log?.(`start ${lang}${local ? " on device" : ""}`);
    Speech.start({
      lang,
      interimResults: true,
      continuous: true,
      addsPunctuation: false,
      requiresOnDeviceRecognition: local,
    });
  };
  const finish = () => {
    for (const listener of listeners) listener.remove();
    on.stopped(failed);
  };
  const listeners = [
    Speech.addListener("audiostart", () => on.status?.("ready")),
    Speech.addListener("speechstart", () => on.status?.("speech")),
    Speech.addListener("result", ({ results, isFinal }) => {
      if (!wanted) return;
      const text = results[0]?.transcript.trim() ?? "";
      on.log?.(`${isFinal ? "final" : "interim"} ${text}`);
      on.heard(text, false);
      words.result(0, text, isFinal);
    }),
    Speech.addListener("error", ({ error, message }) => {
      on.log?.(`error ${error} ${message}`);
      // The phone may offer on-device dictation but not for this language: use the network instead.
      if (local && (error === "language-not-supported" || error === "service-not-allowed")) local = false;
      else if (error !== "no-speech" && error !== "speech-timeout" && error !== "aborted") failed = error;
    }),
    Speech.addListener("end", () => {
      words.end();
      on.log?.("end");
      quickEnds = Date.now() - began < 1000 ? quickEnds + 1 : 0;
      if (!failed && quickEnds >= 3) failed = "aborted";
      if (wanted && !failed) start();
      else finish();
    }),
  ];

  void (async () => {
    const { granted, canAskAgain } = await Speech.requestPermissionsAsync();
    if (!granted) failed = canAskAgain ? "not-allowed" : "not-allowed-permanent";
    else local = await onDevice(lang, on.log);
    if (wanted && !failed) start();
    else finish();
  })().catch((error) => {
    on.log?.(String(error));
    failed = "unknown";
    finish();
  });

  return () => {
    wanted = false;
    words.end();
    Speech.abort();
  };
}
