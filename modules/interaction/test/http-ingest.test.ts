import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createIngestHandler, type IngestOutcome } from "../api/index.ts";

async function call(outcome: IngestOutcome | Error, init: RequestInit & { path?: string } = {}) {
  const seen: unknown[] = [];
  const server = createServer(createIngestHandler({ maxBytes: 64,
    ingest: async (r) => { seen.push(r); if (outcome instanceof Error) throw outcome; return outcome; } }));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  try {
    const res = await fetch(`http://127.0.0.1:${port}${init.path ?? "/ingest/v1/webhooks/0b6f3c1e-1111-4222-8333-944455556667"}`,
      { method: "POST", headers: { "content-type": "application/json" }, body: "{}", ...init });
    return { status: res.status, body: await res.text(), retry: res.headers.get("retry-after"), seen };
  } finally {
    server.close();
  }
}

test("each outcome has its own status; none is collapsed into success", async () => {
  const want: [IngestOutcome, number][] = [
    [{ kind: "accepted", receiptId: "r" }, 202], [{ kind: "quarantined", receiptId: "r" }, 202], [{ kind: "duplicate", receiptId: "r" }, 200],
    [{ kind: "conflict" }, 409], [{ kind: "unauthenticated" }, 401], [{ kind: "rate_limited" }, 429], [{ kind: "unavailable" }, 503]];
  for (const [outcome, status] of want) assert.equal((await call(outcome)).status, status, outcome.kind);
});
test("a failure inside is 503 with retry-after and leaks nothing", async () => {
  const r = await call(new Error("password=hunter2 at 10.0.0.1"));
  assert.equal(r.status, 503);
  assert.ok(r.retry);
  assert.ok(!r.body.includes("hunter2"));
});
test("wrong path, method, content type and oversize never reach ingestion", async () => {
  const ok: IngestOutcome = { kind: "accepted", receiptId: "r" };
  for (const [init, status] of [
    [{ path: "/ingest/v1/webhooks/not-a-uuid" }, 404], [{ method: "GET", body: null }, 405],
    [{ headers: { "content-type": "text/html" } }, 415], [{ body: "x".repeat(65) }, 413]] as const) {
    const r = await call(ok, init as RequestInit);
    assert.equal(r.status, status);
    assert.equal(r.seen.length, 0);
  }
});
