// Production quality signals from records that already exist. Pure. A signal is a rate with its sample; a change of rate is a
// reason to look, not a finding that a model is wrong. Nothing here holds a customer's words.
import { rate, type Rate } from "./metrics.ts";

/** One thing that happened. `hit` is whether it counts toward the signal; `category` makes the signal a distribution. */
export interface Observation {
  signal: string;
  capability: string;
  language: string;
  model: string;
  hit: boolean;
  /** Set for distribution signals: the share of each category among the observations of the signal. */
  category?: string;
  /** What a person could look at, by id only. */
  source?: { kind: "proposal" | "interpretation" | "agent_run"; id: string; receiptId: string };
}
export interface SignalRow { signal: string; capability: string; language: string; model: string; hits: number; n: number }
export interface Thresholds { minSamples: number | null; maxChange: number | null }
export type SignalStatus = "not_configured" | "no_baseline" | "insufficient" | "stable" | "changed";
export interface Assessed extends SignalRow { rate: Rate; baseline: (SignalRow & { rate: Rate }) | null; status: SignalStatus }

export const keyOf = (r: Pick<SignalRow, "signal" | "capability" | "language" | "model">) =>
  `${r.signal}|${r.capability}|${r.language}|${r.model}`;

/** "language" is a distribution over languages; "intent_share" one over intents, named signal:category. */
export function signalRows(observations: readonly Observation[]): SignalRow[] {
  const counted = new Map<string, SignalRow>();
  const totals = new Map<string, number>();
  const shares = new Map<string, SignalRow>();
  for (const o of observations) {
    if (o.category !== undefined) {
      const whole = `${o.signal}|${o.capability}`;
      totals.set(whole, (totals.get(whole) ?? 0) + 1);
      const row: SignalRow = o.signal === "language_share"
        ? { signal: o.signal, capability: o.capability, language: o.category, model: "*", hits: 1, n: 0 }
        : { signal: `${o.signal}:${o.category}`, capability: o.capability, language: "*", model: "*", hits: 1, n: 0 };
      const found = shares.get(keyOf(row));
      if (found) found.hits++;
      else shares.set(keyOf(row), row);
      continue;
    }
    const row = { signal: o.signal, capability: o.capability, language: o.language, model: o.model, hits: 0, n: 0 };
    const found = counted.get(keyOf(row)) ?? row;
    found.n++;
    if (o.hit) found.hits++;
    counted.set(keyOf(row), found);
  }
  for (const s of shares.values()) s.n = totals.get(`${s.signal.split(":")[0]}|${s.capability}`)!;
  return [...counted.values(), ...shares.values()].sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
}

const isShare = (signal: string) => signal === "language_share" || signal.startsWith("intent_share:");

/** Compares the window with the baseline. Without both thresholds nothing is called changed. */
export function assessSignals(current: readonly SignalRow[], baselines: readonly SignalRow[], t: Thresholds): Assessed[] {
  const base = new Map(baselines.map((b) => [keyOf(b), b]));
  const seen = new Set(current.map(keyOf));
  // A category that has disappeared is a change too.
  const gone = baselines.filter((b) => isShare(b.signal) && !seen.has(keyOf(b))).map((b) => {
    const sibling = current.find((c) => c.capability === b.capability && c.signal.split(":")[0] === b.signal.split(":")[0]);
    return { signal: b.signal, capability: b.capability, language: b.language, model: b.model, hits: 0, n: sibling?.n ?? 0 };
  });
  // Likewise a category that is new: in the baseline its share was nothing.
  const wholeOf = (r: SignalRow) => `${r.signal.split(":")[0]}|${r.capability}`;
  const baseTotals = new Map(baselines.filter((b) => isShare(b.signal)).map((b) => [wholeOf(b), b.n]));
  return [...current, ...gone].map((row) => {
    const before = base.get(keyOf(row)) ?? (isShare(row.signal) && baseTotals.has(wholeOf(row))
      ? { ...row, hits: 0, n: baseTotals.get(wholeOf(row))! } : undefined);
    const now = rate(row.hits, row.n);
    const then = before ? { ...before, rate: rate(before.hits, before.n) } : null;
    let status: SignalStatus;
    if (t.minSamples === null || t.maxChange === null) status = "not_configured";
    else if (!then) status = "no_baseline";
    else if (row.n < t.minSamples || then.n < t.minSamples) status = "insufficient";
    else status = Math.abs(now.value! - then.rate.value!) > t.maxChange ? "changed" : "stable";
    return { ...row, rate: now, baseline: then, status };
  });
}
