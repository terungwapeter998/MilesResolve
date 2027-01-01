// Runs one fault experiment against the local compose deployment and writes what was seen. It restores the fault even when
// something goes wrong, and it decides nothing: a person compares the record with the hypothesis and records the result.
//
//   MR_CHAOS_NOT_PRODUCTION=yes node tools/reliability/chaos.ts <id> [--out record.json]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export interface Experiment {
  id: string; title: string; hypothesis: string; blastRadius: string; abort: string; holdSeconds: number; watch: string[];
  inject?: string[]; restore?: string[]; network?: { service: string; name: string };
}
export const load = (): Experiment[] => JSON.parse(readFileSync(new URL("./experiments.json", import.meta.url), "utf8"));

const compose = fileURLToPath(new URL("../../deploy/compose.yaml", import.meta.url));
const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const dc = (...args: string[]) => docker("compose", "-f", compose, ...args);
const pause = (s: number) => new Promise((r) => setTimeout(r, s * 1000));

async function probe(urls: string[]) {
  return Promise.all(urls.map(async (url) => {
    try { return { url, status: (await fetch(url, { signal: AbortSignal.timeout(5000) })).status }; }
    catch { return { url, status: 0 }; }
  }));
}

async function run() {
  const [id, ...rest] = process.argv.slice(2);
  const x = load().find((e) => e.id === id);
  if (!x) throw new Error(`no such experiment; known: ${load().map((e) => e.id).join(", ")}`);
  if (process.env.MR_CHAOS_NOT_PRODUCTION !== "yes" || process.env.MR_ENVIRONMENT === "production") {
    throw new Error("set MR_CHAOS_NOT_PRODUCTION=yes, and never run this against production");
  }
  const record: Record<string, unknown> = { id: x.id, hypothesis: x.hypothesis, abort: x.abort, startedAt: new Date().toISOString() };
  record.before = { services: dc("ps", "--format", "json"), probes: await probe(x.watch) };
  const container = x.network ? dc("ps", "-q", x.network.service).trim() : "";
  try {
    if (x.network) docker("network", "disconnect", x.network.name, container);
    else dc(...x.inject!);
    record.injectedAt = new Date().toISOString();
    await pause(x.holdSeconds);
    record.during = { probes: await probe(x.watch) };
  } finally {
    if (x.network) docker("network", "connect", x.network.name, container);
    else dc(...x.restore!);
    record.restoredAt = new Date().toISOString();
  }
  await pause(30);
  record.after = { services: dc("ps", "--format", "json"), probes: await probe(x.watch), logs: dc("logs", "--since", String(record.startedAt), "--no-color").slice(-20_000) };
  const out = rest[0] === "--out" ? rest[1]! : `${x.id}-${Date.now()}.json`;
  writeFileSync(out, JSON.stringify(record, null, 2));
  console.log(`written ${out}. Compare with the hypothesis, then: node apps/operator/cli.ts recovery-record chaos passed|failed ...`);
}

if (process.argv[1]?.endsWith("chaos.ts")) await run();
