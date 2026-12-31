// The calculations. Pure. A quantity with nothing to measure is null, never zero and never one.

export interface Rate { successes: number; n: number; value: number | null; low: number | null; high: number | null }

/** Wilson score interval, 95% unless z says otherwise. Assumes independent cases, which hand-written sets may not be. */
export function rate(successes: number, n: number, z = 1.959964): Rate {
  if (n === 0) return { successes, n, value: null, low: null, high: null };
  const p = successes / n, z2 = z * z, d = 1 + z2 / n;
  const mid = (p + z2 / (2 * n)) / d, half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / d;
  return { successes, n, value: p, low: Math.max(0, mid - half), high: Math.min(1, mid + half) };
}

export interface ClassScore { support: number; predicted: number; precision: number | null; recall: number | null; f1: number | null;
  falsePositiveRate: number | null; falseNegativeRate: number | null }
export interface Classification {
  n: number; accuracy: Rate; macroF1: number | null; weightedF1: number | null;
  perClass: Record<string, ClassScore>; confusion: Record<string, Record<string, number>>;
}

/** `pairs` are [expected, actual]. Macro F1 averages the classes that occur in the expected labels; one never predicted counts 0. */
export function classification(pairs: readonly (readonly [string, string])[]): Classification {
  const confusion: Record<string, Record<string, number>> = Object.create(null);
  const predicted = new Map<string, number>();
  let right = 0;
  for (const [want, got] of pairs) {
    const row = (confusion[want] ??= Object.create(null) as Record<string, number>);
    row[got] = (row[got] ?? 0) + 1;
    predicted.set(got, (predicted.get(got) ?? 0) + 1);
    if (want === got) right++;
  }
  const n = pairs.length;
  const perClass: Record<string, ClassScore> = Object.create(null);
  let macro = 0, weighted = 0, classes = 0;
  for (const label of new Set([...Object.keys(confusion), ...predicted.keys()])) {
    const tp = confusion[label]?.[label] ?? 0;
    const support = Object.values(confusion[label] ?? {}).reduce((a, b) => a + b, 0);
    const guessed = predicted.get(label) ?? 0;
    const precision = guessed === 0 ? null : tp / guessed;
    const recall = support === 0 ? null : tp / support;
    const f1 = support === 0 && guessed === 0 ? null : (2 * tp) / (support + guessed);
    perClass[label] = { support, predicted: guessed, precision, recall, f1,
      falsePositiveRate: n === support ? null : (guessed - tp) / (n - support),
      falseNegativeRate: support === 0 ? null : (support - tp) / support };
    if (support > 0) { classes++; macro += f1!; weighted += f1! * support; }
  }
  return { n, accuracy: rate(right, n), macroF1: classes === 0 ? null : macro / classes,
    weightedF1: n === 0 ? null : weighted / n, perClass, confusion };
}

export interface Retrieval { recallAtK: number | null; precisionAtK: number | null; reciprocalRank: number; ndcgAtK: number | null;
  hit: boolean; duplicates: number }

/** One query. `relevant` may carry grades; without them every relevant item counts 1. Precision is over k, not over what came back. */
export function retrieval(ranked: readonly string[], relevant: readonly string[], k = 5, graded: Record<string, number> = {}): Retrieval {
  const wanted = new Set(relevant);
  const unique = [...new Set(ranked)];
  const top = unique.slice(0, k);
  const found = top.filter((r) => wanted.has(r)).length;
  const first = unique.findIndex((r) => wanted.has(r));
  const gain = (id: string) => (wanted.has(id) ? (graded[id] ?? 1) : 0);
  const dcg = (ids: readonly string[]) => ids.reduce((a, id, i) => a + gain(id) / Math.log2(i + 2), 0);
  const ideal = dcg([...wanted].sort((a, b) => gain(b) - gain(a)).slice(0, k));
  return { recallAtK: wanted.size === 0 ? null : found / wanted.size, precisionAtK: k === 0 ? null : found / k,
    reciprocalRank: first < 0 ? 0 : 1 / (first + 1), ndcgAtK: ideal === 0 ? null : dcg(top) / ideal, hit: found > 0,
    duplicates: ranked.length - unique.length };
}

export const mean = (values: readonly (number | null)[]): number | null => {
  const real = values.filter((v): v is number => v !== null);
  return real.length === 0 ? null : real.reduce((a, b) => a + b, 0) / real.length;
};

/** Nearest-rank percentile. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]!;
}

export interface Calibration { n: number; brier: number; ece: number; bins: { from: number; n: number; confidence: number; accuracy: number }[] }

/** Only for a signal the system actually gives. Null when it gives none. */
export function calibration(points: readonly { confidence: number; correct: boolean }[], bins = 10): Calibration | null {
  if (points.length === 0) return null;
  let brier = 0;
  const held = Array.from({ length: bins }, () => ({ n: 0, confidence: 0, correct: 0 }));
  for (const p of points) {
    brier += (p.confidence - (p.correct ? 1 : 0)) ** 2;
    const bin = held[Math.min(bins - 1, Math.max(0, Math.floor(p.confidence * bins)))]!;
    bin.n++; bin.confidence += p.confidence; bin.correct += p.correct ? 1 : 0;
  }
  const filled = held.flatMap((b, i) => b.n === 0 ? [] : [{ from: i / bins, n: b.n, confidence: b.confidence / b.n, accuracy: b.correct / b.n }]);
  return { n: points.length, brier: brier / points.length,
    ece: filled.reduce((a, b) => a + (b.n / points.length) * Math.abs(b.confidence - b.accuracy), 0), bins: filled };
}

export interface Agreement { items: number; raters: number; raw: number | null; kappa: number | null; method: "cohen" | "fleiss" }

/** Two raters over the same items. Kappa is null when chance agreement is total: it is then undefined. */
export function cohen(pairs: readonly (readonly [string, string])[]): Agreement {
  const n = pairs.length;
  if (n === 0) return { items: 0, raters: 2, raw: null, kappa: null, method: "cohen" };
  const a = new Map<string, number>(), b = new Map<string, number>();
  let same = 0;
  for (const [x, y] of pairs) {
    a.set(x, (a.get(x) ?? 0) + 1);
    b.set(y, (b.get(y) ?? 0) + 1);
    if (x === y) same++;
  }
  const observed = same / n;
  const chance = [...a].reduce((sum, [label, count]) => sum + (count / n) * ((b.get(label) ?? 0) / n), 0);
  return { items: n, raters: 2, raw: observed, kappa: chance === 1 ? null : (observed - chance) / (1 - chance), method: "cohen" };
}

/** Every item rated by the same number of raters (at least two); items rated differently often are refused, not dropped. */
export function fleiss(items: readonly (readonly string[])[]): Agreement {
  const raters = items[0]?.length ?? 0;
  if (items.length === 0 || raters < 2) return { items: items.length, raters, raw: null, kappa: null, method: "fleiss" };
  if (items.some((i) => i.length !== raters)) throw new Error("Fleiss' kappa needs the same number of raters for every item");
  const totals = new Map<string, number>();
  let observed = 0;
  for (const item of items) {
    const counts = new Map<string, number>();
    for (const label of item) counts.set(label, (counts.get(label) ?? 0) + 1);
    for (const [label, c] of counts) totals.set(label, (totals.get(label) ?? 0) + c);
    observed += [...counts.values()].reduce((a, c) => a + c * (c - 1), 0) / (raters * (raters - 1));
  }
  observed /= items.length;
  const chance = [...totals.values()].reduce((a, c) => a + (c / (items.length * raters)) ** 2, 0);
  return { items: items.length, raters, raw: observed, kappa: chance === 1 ? null : (observed - chance) / (1 - chance), method: "fleiss" };
}

/** Exact two-sided McNemar test for paired outcomes: `lost` passed before and fail now, `gained` the reverse. */
export function mcnemar(lost: number, gained: number): number {
  const n = lost + gained;
  if (n === 0) return 1;
  // binomial(n, 1/2) tail, in logarithms so that large n does not overflow
  let term = -n * Math.LN2, sum = 0;
  for (let k = 0; k <= Math.min(lost, gained); k++) {
    if (k > 0) term += Math.log((n - k + 1) / k);
    sum += Math.exp(term);
  }
  return Math.min(1, 2 * sum);
}

/** Holm step-down adjustment for several comparisons at once. */
export function holm(p: Record<string, number>): Record<string, number> {
  const ordered = Object.entries(p).sort((a, b) => a[1] - b[1]);
  let worst = 0;
  return Object.fromEntries(ordered.map(([name, value], i) => [name, (worst = Math.max(worst, Math.min(1, (ordered.length - i) * value)))]));
}
