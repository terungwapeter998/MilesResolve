// What a person may say an interpretation should have been: codes from the same taxonomy, never words. No I/O.
import { INTENT_CODES, TOPIC_CODES, URGENCY_KINDS } from "../../../libs/interpretation/src/contract.ts";

export interface Correction {
  intents: string[]; // the first is the primary one
  topics: string[];
  languages: string[];
  urgency: string[];
}

/** The correction without repeats, or null when something in it is not an allowed code. */
export function checkCorrection(c: Correction): Correction | null {
  const unique = (list: string[], ok: (v: string) => boolean) => {
    const out = [...new Set(list)];
    return out.length <= 40 && out.every(ok) ? out : null;
  };
  const intents = unique(c.intents, (v) => INTENT_CODES.includes(v)), topics = unique(c.topics, (v) => TOPIC_CODES.includes(v)),
    languages = unique(c.languages, (v) => /^[a-z]{2,3}$/.test(v)), urgency = unique(c.urgency, (v) => URGENCY_KINDS.includes(v));
  return intents?.length && topics && languages && urgency ? { intents, topics, languages, urgency } : null;
}
