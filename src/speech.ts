import { settler } from "./settle";

/** The Web Speech API, which TypeScript's DOM types leave out. */
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: (event: {
    resultIndex: number;
    results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
  }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  onaudiostart: () => void;
  onspeechstart: () => void;
  onspeechend: () => void;
  start(): void;
  abort(): void;
  processLocally?: boolean;
};

type Local = { langs: string[]; processLocally: true };
type Recognizer = (new () => Recognition) & {
  available?(options: Local): Promise<"unavailable" | "downloadable" | "downloading" | "available">;
  install?(options: Local): Promise<boolean>;
};

const recognition = () => {
  const scope = globalThis as { SpeechRecognition?: Recognizer; webkitSpeechRecognition?: Recognizer };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
};

export const canListen = () => Boolean(recognition());

// A language pack can only be downloaded right after a tap, which a slow failure outlives. Holds that failure.
let needsTap: string | undefined;

export type Status = "connecting" | "ready" | "speech" | "downloading";

/** How long a working recognizer may hear speech without writing any of it. */
const DEAF_MS = 8000;
const NOISE_MS = 2000;

/** Listens until stopped. Returns how to stop. */
export function listen(
  lang: string,
  on: {
    heard(text: string, final: boolean, previous?: string): void;
    stopped(error?: string): void;
    status?(status: Status): void;
    log?(line: string): void;
  },
  deafMs = DEAF_MS,
  quietMs?: number,
): () => void {
  const words = settler((text, previous) => on.heard(text, true, previous), quietMs);
  const Speech = recognition()!;
  const session = new Speech();
  session.lang = lang;
  session.continuous = true;
  session.interimResults = true;
  let wanted = true;
  let failed: string | undefined;
  let switching = false;
  let deaf: ReturnType<typeof setTimeout> | undefined;
  let written = false;
  let spoke = 0;
  let began = 0;
  let quickEnds = 0;

  const start = () => {
    began = Date.now();
    written = false;
    on.status?.("connecting");
    on.log?.(`start ${lang}${session.processLocally ? " on device" : ""}`);
    session.start();
  };

  // Chromium browsers without Google's speech service (Dia among them) fail with "network", but can recognize on device.
  const onDevice = async () => {
    const options: Local = { langs: [lang], processLocally: true };
    const status = await Speech.available?.(options);
    if (!status || status === "unavailable") return false;
    return status === "available" || Boolean(await Speech.install?.(options));
  };

  const switchToDevice = (reason = "network") => {
    switching = true;
    on.status?.("downloading");
    void onDevice()
      .then(
        (ready) => (ready ? undefined : reason),
        (error: Error) => (error.name === "NotAllowedError" ? "tap" : reason),
      )
      .then((error) => {
        switching = false;
        needsTap = error === "tap" ? reason : undefined;
        if (!wanted) return;
        if (error) return on.stopped(error);
        failed = undefined;
        session.processLocally = true;
        quickEnds = 0;
        start();
      });
  };

  session.onaudiostart = () => {
    on.log?.("audio");
    on.status?.("ready");
  };
  // Some browsers (Dia) take the audio and never write anything, without reporting an error.
  session.onspeechstart = () => {
    on.log?.("speech");
    on.status?.("speech");
    spoke = Date.now();
    if (written || deaf) return;
    deaf = setTimeout(() => {
      failed = "deaf";
      on.log?.("no text");
      session.abort();
    }, deafMs);
  };
  // A cough or a door is over quickly, and says nothing about the recognizer.
  session.onspeechend = () => {
    if (Date.now() - spoke >= NOISE_MS) return;
    clearTimeout(deaf);
    deaf = undefined;
  };
  session.onresult = ({ resultIndex, results }) => {
    written = true;
    clearTimeout(deaf);
    if (!wanted) return;
    words.keep(results.length);
    for (let i = resultIndex; i < results.length; i++) {
      const text = results[i]![0]!.transcript.trim();
      on.log?.(`${results[i]!.isFinal ? "final" : "interim"} ${i} ${text}`);
      on.heard(text, false);
      words.result(i, text, results[i]!.isFinal);
    }
  };
  session.onerror = ({ error }) => {
    on.log?.(`error ${error}`);
    // Silence is not a failure: the browser ends the session and it starts again.
    if (error !== "no-speech" && error !== "aborted") failed = error;
  };
  session.onend = () => {
    words.end();
    clearTimeout(deaf);
    deaf = undefined;
    on.log?.("end");
    // A session that ends as soon as it starts, over and over, would otherwise restart in a tight loop.
    quickEnds = Date.now() - began < 1000 ? quickEnds + 1 : 0;
    if (!failed && quickEnds >= 3) failed = "aborted";
    if (wanted && !failed) start();
    else if (wanted && (failed === "network" || failed === "deaf") && !session.processLocally) switchToDevice(failed);
    else on.stopped(failed);
  };
  if (needsTap) switchToDevice(needsTap);
  else start();

  return () => {
    wanted = false;
    clearTimeout(deaf);
    // Aborting drops anything not yet final.
    words.end();
    // Between sessions there is nothing to abort, so no "end" would follow.
    if (switching) on.stopped();
    else session.abort();
  };
}
