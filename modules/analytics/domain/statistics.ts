// The statistics used by experiments, comparisons and forecasts. Small, exact in what it assumes, and versioned with the code.

/** Standard normal cumulative probability (Abramowitz and Stegun 26.2.17; error below 7.5e-8). */
export function normalCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const tail = Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI)
    * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - tail : tail;
}
const Z = 1.959963984540054;

export interface Arm { hits: number; of: number }
export interface Difference { points: number; interval: [number, number]; p: number }
const round = (v: number, places = 2) => Math.round(v * 10 ** places) / 10 ** places;

/** Two proportions: treatment minus control, in percentage points. Null when an arm has nothing. */
export function compareProportions(control: Arm, treatment: Arm): Difference | null {
  if (control.of <= 0 || treatment.of <= 0) return null;
  const a = control.hits / control.of, b = treatment.hits / treatment.of;
  const pooled = (control.hits + treatment.hits) / (control.of + treatment.of);
  const se0 = Math.sqrt(pooled * (1 - pooled) * (1 / control.of + 1 / treatment.of));
  const se = Math.sqrt((a * (1 - a)) / control.of + (b * (1 - b)) / treatment.of);
  const p = se0 === 0 ? 1 : 2 * (1 - normalCdf(Math.abs(b - a) / se0));
  return { points: round((b - a) * 100), interval: [round((b - a - Z * se) * 100), round((b - a + Z * se) * 100)], p: round(p, 5) };
}

/** Cases needed in each arm to see `effect` points from `baseline` percent, two-sided 5%, power 80%. */
export function sampleSize(baselinePercent: number, effectPoints: number): number {
  const a = baselinePercent / 100, b = Math.min(0.999, a + effectPoints / 100), mean = (a + b) / 2;
  const n = (Z * Math.sqrt(2 * mean * (1 - mean)) + 0.8416212335729143 * Math.sqrt(a * (1 - a) + b * (1 - b))) ** 2 / (b - a) ** 2;
  return Math.ceil(n);
}

/** An even split that came out this uneven by chance less than once in a thousand means assignment is broken. */
export function splitIsBroken(control: number, treatment: number): boolean {
  const total = control + treatment;
  if (total < 20) return false;
  return 2 * (1 - normalCdf(Math.abs(control - treatment) / Math.sqrt(total))) < 0.001;
}

/** Holm's step-down adjustment, for several measures looked at together. */
export function holm(ps: readonly number[]): number[] {
  const order = ps.map((p, i) => [p, i] as const).sort((x, y) => x[0] - y[0]);
  const out = new Array<number>(ps.length);
  let running = 0;
  order.forEach(([p, i], rank) => {
    running = Math.max(running, Math.min(1, p * (ps.length - rank)));
    out[i] = round(running, 5);
  });
  return out;
}

export interface Cell { hits: number; of: number }
/** Difference in differences of proportions: how much more the treated group moved than the comparison group. */
export function differenceInDifferences(treatedBefore: Cell, treatedAfter: Cell, otherBefore: Cell, otherAfter: Cell) {
  const cells = [treatedBefore, treatedAfter, otherBefore, otherAfter];
  if (cells.some((c) => c.of < 30)) return null; // too little to say anything
  const p = cells.map((c) => c.hits / c.of);
  const effect = p[1]! - p[0]! - (p[3]! - p[2]!);
  const se = Math.sqrt(cells.reduce((sum, c, i) => sum + (p[i]! * (1 - p[i]!)) / c.of, 0));
  return { points: round(effect * 100), interval: [round((effect - Z * se) * 100), round((effect + Z * se) * 100)] as [number, number] };
}
