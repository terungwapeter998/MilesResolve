// A load generator with no dependencies. Open model: requests start on schedule whether or not earlier ones have finished, so
// a slowing system is seen as slow instead of quietly receiving less. Sends unsigned requests unless a request file says
// otherwise, which measures the edge (parse, limit, refuse), not a full intake.
//
//   node tools/reliability/load.ts <profile> <url> [--request request.json] [--out result.json] [--not-local]
//
// request.json: { "method": "POST", "headers": {...}, "body": "..." }
import { readFileSync, writeFileSync } from "node:fs";

// rate is requests per second; each stage is [seconds, rate]
export const PROFILES: Record<string, [number, number][]> = {
  baseline: [[120, 10]],
  load: [[60, 20], [300, 50], [60, 10]],
  stress: [[60, 50], [60, 100], [60, 200], [60, 400], [60, 800]],
  spike: [[60, 10], [30, 500], [120, 10]],
  soak: [[14_400, 25]],
};

export function summarise(latencies: number[], statuses: Record<string, number>, seconds: number) {
  const sorted = [...latencies].sort((a, b) => a - b);
  const at = (p: number) => sorted.length === 0 ? null : sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!;
  const total = Object.values(statuses).reduce((a, b) => a + b, 0);
  const errors = Object.entries(statuses).filter(([s]) => s === "failed" || s.startsWith("5")).reduce((a, [, n]) => a + n, 0);
  return { total, perSecond: seconds > 0 ? Math.round((total / seconds) * 10) / 10 : 0, errorRatio: total ? errors / total : 0,
    p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1), statuses };
}

async function run() {
  const args = process.argv.slice(2);
  const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
  const requestFile = flag("--request"), out = flag("--out");
  const allowRemote = args.includes("--not-local");
  const [profile, url] = args.filter((a) => a !== "--not-local");
  const stages = PROFILES[profile ?? ""];
  if (!stages || !url) throw new Error(`usage: load.ts <${Object.keys(PROFILES).join("|")}> <url>`);
  // Load is a test of one's own system. Anything that is not this machine has to be asked for by name.
  if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname) && !allowRemote) {
    throw new Error("refusing to load a remote host; add --not-local if it is a test environment you own");
  }
  const init = requestFile ? JSON.parse(readFileSync(requestFile, "utf8")) as RequestInit
    : { method: "POST", headers: { "content-type": "application/json" }, body: "{}" };
  const results = [];
  for (const [seconds, rate] of stages) {
    const latencies: number[] = [], statuses: Record<string, number> = {}, open = new Set<Promise<void>>();
    const began = Date.now();
    for (let i = 0; i < seconds * rate; i++) {
      const due = began + (i * 1000) / rate;
      if (due > Date.now()) await new Promise((r) => setTimeout(r, due - Date.now()));
      if (open.size >= 5000) { statuses.not_sent = (statuses.not_sent ?? 0) + 1; continue; } // the generator's own limit
      const started = performance.now();
      const one = fetch(url, { ...init, signal: AbortSignal.timeout(15_000) }).then(async (res) => {
        await res.arrayBuffer();
        statuses[res.status] = (statuses[res.status] ?? 0) + 1;
        latencies.push(Math.round(performance.now() - started));
      }).catch(() => { statuses.failed = (statuses.failed ?? 0) + 1; }).finally(() => open.delete(one));
      open.add(one);
    }
    await Promise.all(open);
    const stage = { rate, seconds, ...summarise(latencies, statuses, (Date.now() - began) / 1000) };
    results.push(stage);
    console.log(JSON.stringify(stage));
  }
  if (out) writeFileSync(out, JSON.stringify({ profile, at: new Date().toISOString(), stages: results }, null, 2));
}

if (process.argv[1]?.endsWith("load.ts")) await run();
