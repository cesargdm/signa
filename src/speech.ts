/** The Web Speech API, which TypeScript's DOM types leave out. */
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: (event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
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

/** Listens until stopped. Returns how to stop. */
export function listen(
  lang: string,
  on: { heard(text: string, final: boolean): void; stopped(error?: string): void },
): () => void {
  const Speech = recognition()!;
  const session = new Speech();
  session.lang = lang;
  session.continuous = true;
  session.interimResults = true;
  let wanted = true;
  let failed: string | undefined;
  let switching = false;

  // Chromium browsers without Google's speech service (Dia among them) fail with "network", but can recognize on device.
  const onDevice = async () => {
    const options: Local = { langs: [lang], processLocally: true };
    const status = await Speech.available?.(options);
    if (!status || status === "unavailable") return false;
    return status === "available" || Boolean(await Speech.install?.(options));
  };

  session.onresult = ({ resultIndex, results }) => {
    for (let i = resultIndex; i < results.length; i++) on.heard(results[i]![0]!.transcript.trim(), results[i]!.isFinal);
  };
  session.onerror = ({ error }) => {
    // Silence is not a failure: the browser ends the session and it starts again.
    if (error !== "no-speech" && error !== "aborted") failed = error;
  };
  session.onend = () => {
    if (wanted && !failed) session.start();
    else if (wanted && failed === "network" && !session.processLocally) {
      switching = true;
      void onDevice()
        .catch(() => false)
        .then((ready) => {
          switching = false;
          if (!wanted) return;
          if (!ready) return on.stopped(failed);
          failed = undefined;
          session.processLocally = true;
          session.start();
        });
    } else on.stopped(failed);
  };
  session.start();

  return () => {
    wanted = false;
    // Between sessions there is nothing to abort, so no "end" would follow.
    if (switching) on.stopped();
    else session.abort();
  };
}
