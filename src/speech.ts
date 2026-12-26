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
};

const recognition = () => {
  const scope = globalThis as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
};

export const canListen = () => Boolean(recognition());

/** Listens until stopped. Returns how to stop. */
export function listen(
  lang: string,
  on: { heard(text: string, final: boolean): void; stopped(error?: string): void },
): () => void {
  const session = new (recognition()!)();
  session.lang = lang;
  session.continuous = true;
  session.interimResults = true;
  let wanted = true;
  let failed: string | undefined;

  session.onresult = ({ resultIndex, results }) => {
    for (let i = resultIndex; i < results.length; i++) on.heard(results[i]![0]!.transcript.trim(), results[i]!.isFinal);
  };
  session.onerror = ({ error }) => {
    // Silence is not a failure: the browser ends the session and it starts again.
    if (error !== "no-speech" && error !== "aborted") failed = error;
  };
  session.onend = () => {
    if (wanted && !failed) session.start();
    else on.stopped(failed);
  };
  session.start();

  return () => {
    wanted = false;
    session.abort();
  };
}
