import { asl } from "./asl";
import { lsm } from "./lsm";

export const languages = { lsm, asl };
export type LanguageId = keyof typeof languages;
