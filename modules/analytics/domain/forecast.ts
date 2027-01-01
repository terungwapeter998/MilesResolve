// Forecasts of daily counts. Two plain methods are tried on past weeks the method did not see; the one that was closer is
// used, and its past errors give the range. No forecast without eight weeks of history.
export const MIN_DAYS = 56, HORIZON = 14;

type Method = (history: number[], ahead: number) => number;
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

export const METHODS: Record<string, Method> = {
  // the same weekday, averaged over the last four weeks
  "weekday-average-1": (h, ahead) => mean([1, 2, 3, 4].map((w) => h[h.length - 7 * w + ((ahead - 1) % 7)]!)),
  // the weekday shape, moved by how the last four weeks compare with the four before
  "weekday-trend-1": (h, ahead) => {
    const recent = mean(h.slice(-28)), before = mean(h.slice(-56, -28));
    const step = (recent - before) / 28; // change per day
    return Math.max(0, METHODS["weekday-average-1"]!(h, ahead) + step * (14 + ahead));
  },
};

export interface Forecast { method: string; historyDays: number; meanError: number; points: { day: number; value: number; low: number; high: number }[] }

/** `history` is one count a day, oldest first, with no gaps. */
export function forecast(history: number[]): Forecast | null {
  if (history.length < MIN_DAYS + 7) return null;
  const trials = Object.entries(METHODS).map(([name, method]) => {
    const errors: number[] = [];
    // each origin only sees what came before it
    for (let end = MIN_DAYS; end + 7 <= history.length; end += 7) {
      const seen = history.slice(0, end);
      for (let ahead = 1; ahead <= 7; ahead++) errors.push(history[end + ahead - 1]! - method(seen, ahead));
    }
    return { name, method, errors, meanError: mean(errors.map(Math.abs)) };
  });
  const best = trials.sort((a, b) => a.meanError - b.meanError)[0]!;
  const sorted = [...best.errors].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))]!;
  const one = (v: number) => Math.round(Math.max(0, v) * 10) / 10;
  return { method: best.name, historyDays: history.length, meanError: Math.round(best.meanError * 100) / 100,
    points: Array.from({ length: HORIZON }, (_, i) => {
      const value = best.method(history, i + 1);
      return { day: i + 1, value: one(value), low: one(value + at(0.1)), high: one(value + at(0.9)) };
    }) };
}
