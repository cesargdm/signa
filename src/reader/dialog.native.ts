import type { Skeleton } from "../core/rig";
import type { LanguageId } from "../languages";

/** Reading signs from the camera needs a browser; the button is only shown on the web. */
export function setupReader(_bind: Skeleton, _language: () => LanguageId, _use: (text: string) => void) {
  return () => {};
}
