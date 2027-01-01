// After a deployment or a restore: is each process alive and ready, are its loops beating, and does the public edge refuse
// what it should? Reads only. node tools/reliability/smoke.ts <admin url> [<admin url> ...] [--intake <url>]
const args = process.argv.slice(2);
const at = args.indexOf("--intake");
const intake = at >= 0 ? args.splice(at, 2)[1] : undefined;
if (args.length === 0) throw new Error("name at least one admin address, for example http://127.0.0.1:9090");

let failed = 0;
async function check(name: string, url: string, want: (status: number) => boolean, init?: RequestInit) {
  let outcome: string;
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(5000), redirect: "manual" });
    outcome = want(res.status) ? "ok" : `status ${res.status}`;
  } catch {
    outcome = "unreachable";
  }
  if (outcome !== "ok") failed++;
  console.log(`${outcome === "ok" ? "PASS" : "FAIL"}  ${name}${outcome === "ok" ? "" : `: ${outcome}`}`);
}

for (const base of args) {
  await check(`${base} alive`, `${base}/healthz`, (s) => s === 200);
  await check(`${base} ready`, `${base}/readyz`, (s) => s === 200);
  await check(`${base} metrics`, `${base}/metrics`, (s) => s === 200);
}
if (intake) {
  // an unsigned message must be refused, not accepted and not a server error
  await check("intake refuses an unsigned message", intake, (s) => s >= 400 && s < 500,
    { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  await check("intake does not serve metrics", new URL("/metrics", intake).href, (s) => s !== 200);
}
process.exit(failed === 0 ? 0 : 1);
