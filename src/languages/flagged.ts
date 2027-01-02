import type { LanguageId } from "./index";

export type InaccuracyReason = "handshape" | "movement" | "location" | "wrong-sign" | "other";

export type StaticFlag = {
  reason: InaccuracyReason;
  note: string;
};

/**
 * Internal-only registry of signs flagged for inaccurate animation pending reference re-transcription.
 * Surfaced only in internal tooling and ?sheet review mode (never shown as public UI warnings).
 */
export const FLAGGED_SIGNS: Record<LanguageId, Record<string, StaticFlag>> = {
  lsm: {
    abrazar: { reason: "movement", note: "Manos con voz p.196 encoded as static b in space" },
    manejar: { reason: "movement", note: "Manos con voz p.212 encoded as static s in space" },
    saludar: { reason: "movement", note: "Manos con voz p.220 encoded as static s in space" },
    madre: { reason: "location", note: "Manos con voz p.148 encoded on palmBack still instead of chin" },
    padre: { reason: "location", note: "Manos con voz p.151 encoded on palmBack still instead of chin" },
    estornudar: { reason: "location", note: "CDMX S-50 p.310 misparsed as headTop still" },
    sur: { reason: "location", note: "CDMX S-122 p.334 misparsed as headTop still" },
  },
  asl: {},
};
