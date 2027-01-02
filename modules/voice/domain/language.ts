// Which language to use, and why. Order of sources decides; scores from different providers are never compared.

/** Strongest first. */
export const SOURCES = ["explicit_request", "profile_preference", "confirmed_previous", "tenant_record", "speech_identification",
  "conversation_behaviour", "interaction_history", "tenant_default"] as const;
export type Source = (typeof SOURCES)[number];

export const FALLBACK = ["en", "de", "es", "fr", "ru", "hi", "zh", "sw"] as const;

export interface Evidence {
  source: Source;
  language: string;      // ISO 639; Nigerian Pidgin is "pcm"
  at: string;            // when it was observed, ISO 8601
  provider?: string;
  model?: string;
  confidence?: number;   // on that provider's own scale, kept for the record only
}

export interface Decision {
  language: string;
  /** selected: use it. confirm: use it only after asking. fallback: offer it and ask. human: no language can be offered. */
  outcome: "selected" | "confirm" | "fallback" | "human";
  source: Source | "fallback_portfolio";
  reason: string;
  alternatives: string[];
}

const LANGUAGE = /^[a-z]{2,3}$/;
const newestFirst = (a: Evidence, b: Evidence) => Date.parse(b.at) - Date.parse(a.at);

export function decideLanguage(evidence: readonly Evidence[], offerable: ReadonlySet<string>,
  fallback: readonly string[] = FALLBACK): Decision {
  const usable = evidence.filter((e) => LANGUAGE.test(e.language) && !Number.isNaN(Date.parse(e.at)));
  const ranked = SOURCES.flatMap((s) => usable.filter((e) => e.source === s).sort(newestFirst));
  const alternatives = [...new Set(ranked.map((e) => e.language))];
  const spare = fallback.filter((l) => offerable.has(l));
  const chosen = ranked[0];
  const decided = (d: Omit<Decision, "alternatives">): Decision =>
    ({ ...d, alternatives: [...new Set([...alternatives, ...spare])].filter((l) => l !== d.language) });

  if (chosen && offerable.has(chosen.language)) {
    const source = chosen.source;
    if (source === "explicit_request") return decided({ language: chosen.language, outcome: "selected", source, reason: "customer_asked" });
    // what is being heard now contradicts what was stored, or two identifiers disagree: ask, do not assume
    const heard = usable.filter((e) => e.source === "speech_identification");
    const latestPerProvider = [...new Set(heard.map((e) => e.provider ?? ""))]
      .map((p) => heard.filter((e) => (e.provider ?? "") === p).sort(newestFirst)[0]!);
    if (new Set(latestPerProvider.map((e) => e.language)).size > 1) {
      return decided({ language: chosen.language, outcome: "confirm", source, reason: "identifiers_disagree" });
    }
    if (latestPerProvider.length > 0 && latestPerProvider[0]!.language !== chosen.language) {
      return decided({ language: chosen.language, outcome: "confirm", source, reason: "speech_differs" });
    }
    return decided({ language: chosen.language, outcome: "selected", source, reason: "by_precedence" });
  }
  const reason = chosen ? "not_qualified" : "no_evidence";
  // Someone who asked for a language we cannot serve is offered a person; another language is only ever a question.
  if (chosen?.source === "explicit_request") {
    return decided({ language: chosen.language, outcome: "human", source: chosen.source, reason });
  }
  if (spare[0]) return decided({ language: spare[0], outcome: "fallback", source: "fallback_portfolio", reason });
  return decided({ language: chosen?.language ?? "und", outcome: "human", source: chosen?.source ?? "fallback_portfolio", reason });
}
