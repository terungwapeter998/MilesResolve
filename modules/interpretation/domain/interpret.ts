// Turns a shape-checked answer into what is recorded: codes and positions, no words. One unfindable quote rejects it all.
import type { Span } from "../../../libs/foundation/src/sensitive-text.ts";
import type { Answer, Quoted } from "../../../libs/interpretation/src/contract.ts";
import { locate, type Evidence } from "./evidence.ts";

const MAX_ITEMS = 40;
const SENSITIVE_TYPE = { email: "email", card: "payment_card", phone: "phone" } as const;

type Located<T> = Omit<T, "quote"> & Evidence;
export interface Result {
  languages: Located<Answer["languages"][number]>[];
  intents: Located<Answer["intents"][number]>[];
  topics: Located<Answer["topics"][number]>[];
  entities: ({ type: string; method: "model" | "rule" } & Evidence)[];
  urgencySignals: Located<Answer["urgencySignals"][number]>[];
  sentiment: string;
  abstention: string;
}
export interface Input { sent: string; original: string; spans: Span[]; riskReasons: string[] }
export type Outcome =
  | { ok: true; status: "completed" | "review_required"; result: Result }
  | { ok: false; problem: "invalid_evidence" | "invalid_language" | "too_many" };

export function interpret(answer: Answer, input: Input): Outcome {
  const lists = [answer.languages, answer.intents, answer.topics, answer.entities, answer.urgencySignals];
  if (lists.some((l) => l.length > MAX_ITEMS) || input.spans.length > MAX_ITEMS) return { ok: false, problem: "too_many" };
  if (answer.languages.some((l) => !/^[a-z]{2,3}$/.test(l.code))) return { ok: false, problem: "invalid_language" };

  let unfound = false;
  const place = <T extends Quoted>(items: T[]) => items.map(({ quote, ...rest }) => {
    const at = locate(quote, input.sent, input.original, input.spans);
    if (!at) unfound = true;
    return { ...(rest as Omit<T, "quote">), ...at! };
  });
  const points = (end: number) => [...input.original.slice(0, end)].length;
  const byRule = input.spans.map((s) => ({ type: SENSITIVE_TYPE[s.kind] as string, start: points(s.start), end: points(s.end),
    repeated: false, method: "rule" as const }));
  const result: Result = {
    languages: place(answer.languages),
    intents: place(answer.intents),
    topics: place(answer.topics),
    entities: [...byRule, ...place(answer.entities).map((e) => ({ ...e, method: "model" as const }))],
    urgencySignals: place(answer.urgencySignals),
    sentiment: answer.sentiment,
    abstention: answer.abstention,
  };
  if (unfound) return { ok: false, problem: "invalid_evidence" };

  let at = 0, words = "";
  for (const s of input.spans) { words += input.original.slice(at, s.start); at = s.end; }
  if (!/\p{L}/u.test(words + input.original.slice(at))) {
    result.languages = [{ code: "und", start: 0, end: points(input.original.length), repeated: false }];
  }
  const review = answer.needsHuman || answer.abstention !== "none" || input.riskReasons.length > 0
    || answer.intents.length === 0 || answer.intents.some((i) => i.code === "unknown");
  return { ok: true, status: review ? "review_required" : "completed", result };
}

/** What an evaluation compares. Null when the answer would be rejected. */
export function score(answer: Answer, sent: string): Record<string, string> | null {
  if (!interpret(answer, { sent, original: sent, spans: [], riskReasons: [] }).ok) return null;
  return {
    primary: answer.intents.find((i) => i.role === "primary")?.code ?? "none",
    intents: [...new Set(answer.intents.map((i) => i.code))].sort().join(","),
    abstention: answer.abstention,
  };
}

/** score(), and also the languages, the entity types and the urgency signals, for a dataset that labels them. */
export function scoreForEvaluation(answer: Answer, sent: string): Record<string, string> | null {
  const basic = score(answer, sent);
  if (!basic) return null;
  const set = (values: string[]) => [...new Set(values)].sort().join(",");
  return { ...basic, languages: set(answer.languages.map((l) => l.code)), entities: set(answer.entities.map((e) => e.type)),
    urgency: set(answer.urgencySignals.map((u) => u.kind)) };
}
