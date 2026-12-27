import * as Voice from "expo-speech";

export type SpeechOwner = "app" | "reader";

let activeOwner: SpeechOwner | undefined;

export const maxSpeechInputLength = Voice.maxSpeechInputLength;

export function speakOwned(
  owner: SpeechOwner,
  phrase: string,
  options?: Voice.SpeechOptions,
  replace = false,
) {
  if (replace || (activeOwner && activeOwner !== owner)) void Voice.stop();
  activeOwner = owner;
  Voice.speak(phrase, options);
}

export function stopOwned(owner: SpeechOwner) {
  if (activeOwner !== owner) return;
  activeOwner = undefined;
  void Voice.stop();
}

export function stopAllVoice() {
  activeOwner = undefined;
  void Voice.stop();
}
