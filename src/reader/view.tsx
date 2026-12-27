import type { Skeleton } from "../core/rig";
import type { LanguageId } from "../languages";

export type SignReaderProps = {
  bind?: Skeleton;
  lang: LanguageId;
  topOffset: number;
  onUseText: (text: string) => void;
};

/** Camera sign-to-text/speech screen mode is web-only (uses MediaPipe WASM). */
export function SignReaderView(_props: SignReaderProps) {
  return null;
}
