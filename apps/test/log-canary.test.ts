// No log line from the console, intake or worker may carry message content, a token or a secret. A canary is put into all of
// them and pushed through the failure paths: first through the real processes against a stand-in database whose every error
// quotes it, then through the code that needs particular rows to fail in a particular place.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createConsoleHandler } from "../console/api.ts";
import { createAiRunner } from "../worker/ai.ts";
import { observability } from "../shared/runtime.ts";
import { relayOnce } from "../../libs/events/src/relay.ts";
import { createProvider, ProviderError, type Provider, type ProviderName } from "../../modules/ai-runtime/api/index.ts";
import { createIngestHandler, ingest, signWebhook } from "../../modules/interaction/api/index.ts";

// Upper case, so it is never mistaken for one of the platform's own short codes, and short, so truncating cannot hide it.
const CANARY = "CNRY7Q";
const SECRET = `${CANARY}-secret-${"s".repeat(40)}`;
const ID = "0b6f3c1e-1111-4222-8333-944455556667";

const dir = mkdtempSync(join(tmpdir(), "mr-canary-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const file = (name: string, content: string) => { const path = join(dir, name); writeFileSync(path, content); return path; };

function clean(output: string, expected: string[]) {
  assert.ok(!output.includes(CANARY), `a log line carries the canary:\n${output.split("\n").filter((l) => l.includes(CANARY)).join("\n")}`);
  // A test that logged nothing would prove nothing.
  for (const name of expected) assert.ok(output.includes(`"name":"${name}"`), `${name} was never logged:\n${output.slice(0, 2000)}`);
}

// ---- a PostgreSQL that accepts anyone and then fails, quoting the canary the way a real error quotes a row -----------------
const message = (type: string, body: Buffer) => {
  const head = Buffer.alloc(5);
  head.write(type);
  head.writeInt32BE(body.length + 4, 1);
  return Buffer.concat([head, body]);
};
const text = (s: string) => Buffer.from(`${s}\0`);
const int16 = (n: number) => { const b = Buffer.alloc(2); b.writeInt16BE(n); return b; };
const int32 = (n: number) => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
const ready = message("Z", Buffer.from("I"));
const failure = message("E", Buffer.concat([text("SERROR"), text("VERROR"), text("CXX000"), text(`Mfailed on ${SECRET}`),
  text(`DKey (body)=(${CANARY}) already exists`), text(`Wwhile running ${CANARY}`), Buffer.from([0])]));
const oneRow = (value: string) => Buffer.concat([
  message("T", Buffer.concat([int16(1), text("tenant"), int32(0), int16(0), int32(25), int16(-1), int32(-1), int16(0)])),
  message("D", Buffer.concat([int16(1), int32(Buffer.byteLength(value)), Buffer.from(value)])),
  message("C", text("SELECT 1"))]);
// A few queries succeed so that the worker reaches the work behind them: two name a tenant, and the relay claims nothing (the
// worker does its housekeeping only after a claim that did not fail).
const NOTHING_CLAIMED: Record<string, Buffer> = {
  P: message("1", Buffer.alloc(0)), B: message("2", Buffer.alloc(0)), D: message("n", Buffer.alloc(0)), E: message("C", text("SELECT 0")),
};
const ANSWERED = /FROM app\.customer_retention|SELECT tenant_id FROM app\.ai_task/;

function connection(socket: Socket) {
  let buffer = Buffer.alloc(0), started = false, skipping = false, claiming = false;
  socket.on("error", () => {});
  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const at = started ? 1 : 0;
      if (buffer.length < at + 4) return;
      const end = at + buffer.readInt32BE(at);
      if (buffer.length < end) return;
      const type = started ? String.fromCharCode(buffer[0]!) : "";
      const body = buffer.subarray(at + 4, end);
      buffer = buffer.subarray(end);
      if (!started) {
        started = true;
        socket.write(Buffer.concat([message("R", int32(0)), ready]));
      } else if (type === "Q") {
        socket.write(Buffer.concat([ANSWERED.test(body.toString()) ? oneRow(ID) : failure, ready]));
      } else if (type === "P" && body.includes("events.claim")) {
        claiming = true;
        socket.write(NOTHING_CLAIMED.P!);
      } else if (claiming && type !== "S") {
        socket.write(NOTHING_CLAIMED[type] ?? Buffer.alloc(0));
      } else if (type === "P" && !skipping) {
        skipping = true;
        socket.write(failure);
      } else if (type === "S") {
        skipping = claiming = false;
        socket.write(ready);
      }
    }
  });
}

/** Runs a real process until it has logged every name in `until`; returns everything it wrote, on both streams. */
async function run(app: string, env: Record<string, string>, until: string[], poke?: (port: number) => Promise<unknown>) {
  const database = createServer(connection);
  await new Promise<void>((r) => database.listen(0, "127.0.0.1", r));
  let output = "", child: ChildProcess | undefined;
  try {
    child = spawn(process.execPath, [fileURLToPath(new URL(`../${app}/main.ts`, import.meta.url))], { env: {
      ...process.env, PGHOST: "127.0.0.1", PGPORT: String((database.address() as { port: number }).port), PGDATABASE: "mr",
      PGSSLMODE: "disable", MR_PORT: "0", MR_HOST: "127.0.0.1", MR_ADMIN_PORT: "0",
      MR_TOKEN_KEY_FILE: file("token.key", "ab".repeat(32)), MR_TOKEN_KID: "k1", ...env } });
    child.stdout!.on("data", (d) => { output += d; });
    child.stderr!.on("data", (d) => { output += d; });
    const seen = async (names: string[]) => {
      for (const deadline = Date.now() + 20_000; !names.every((n) => output.includes(`"name":"${n}"`));) {
        assert.ok(Date.now() < deadline && child!.exitCode === null, `${app} did not log ${names.join(", ")}:\n${output.slice(0, 2000)}`);
        await new Promise((r) => setTimeout(r, 20));
      }
    };
    if (poke) {
      await seen(["process.started"]);
      await poke(Number(/"name":"process\.started","port":(\d+)/.exec(output)![1]));
    }
    await seen(until);
    return output;
  } finally {
    if (child && child.exitCode === null) {
      const gone = new Promise((r) => child!.once("exit", r));
      child.kill("SIGKILL");
      await gone;
    }
    database.close();
  }
}

test("the worker process logs codes only when the database fails under it", async () => {
  // a database it cannot read holds the recovery gate closed: sweeps that send or delete stay still and say why
  const names = ["recovery.gate_failed", "worker.held", "worker.failed", "support.run_failed"];
  const output = await run("worker", { MR_POLL_MS: "20", MR_AI_OPENAI_KEY_FILE: file("openai.key", SECRET) }, names);
  clean(output, ["process.started", ...names]);
});

test("the intake process logs neither the message, its headers, its signature nor the connection secret", async () => {
  const body = `{"text":"${CANARY}"}`;
  const output = await run("ingest", { MR_SECRETS_DIR: dir, MR_MAX_PER_IP_PER_MINUTE: "3" }, ["ingest.failed", "ingest.rejected"], async (port) => {
    const post = (path: string, type: string) => fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", body,
      headers: { "content-type": type, authorization: `Bearer ${SECRET}`, "x-mr-signature": SECRET } });
    assert.equal((await post(`/ingest/v1/webhooks/${ID}?key=${CANARY}`, "application/json")).status, 404);
    assert.equal((await post(`/ingest/v1/webhooks/${ID}`, "application/json")).status, 503);
    const limited = [];
    for (let n = 0; n < 3; n++) limited.push((await post(`/ingest/v1/webhooks/${ID}`, "application/json")).status);
    assert.ok(limited.includes(429), "the sender limit was reached, so a rejection is logged");
  });
  clean(output, ["ingest.failed", "ingest.rejected"]);
});

const consoleEnv = (during: "0" | "1") => {
  const oidc = "https://id.example.test";
  return {
    MR_PUBLIC_URL: "http://127.0.0.1:1", MR_OIDC_PROVIDER: "test", MR_OIDC_ISSUER: oidc, MR_OIDC_CLIENT_ID: "console",
    MR_OIDC_CLIENT_SECRET_FILE: file("oidc.secret", SECRET), MR_OIDC_AUTHORIZATION_URL: `${oidc}/auth`,
    MR_OIDC_TOKEN_URL: `${oidc}/token`, MR_OIDC_JWKS_URL: `${oidc}/certs`, MR_CONSOLE_DURING_HOLD: during,
  };
};

test("a console that cannot tell whether a recovery hold is on serves nothing, and says so", async () => {
  const output = await run("console", consoleEnv("0"), ["recovery.gate_failed"], async (port) => {
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/customers?q=${CANARY}`)).status, 503);
  });
  clean(output, ["recovery.gate_failed"]);
});

test("the console process logs neither the token, the request nor the client secret", async () => {
  const output = await run("console", consoleEnv("1"), ["console.failed"], async (port) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/customers?q=${CANARY}`, { headers: { authorization: `Bearer ${SECRET}` } });
    assert.equal(res.status, 500);
    assert.ok(!(await res.text()).includes(CANARY));
  });
  clean(output, ["process.started", "console.failed"]);
});

// ---- failures that need particular rows ------------------------------------------------------------------------------------
async function captured(work: (log: ReturnType<typeof observability>["log"], render: () => string) => Promise<unknown>) {
  const { log, metrics } = observability("test");
  const real = process.stdout.write;
  let output = "";
  // Only the log's own lines are taken: the test runner writes to the same stream.
  process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
    if (typeof chunk === "string" && chunk.startsWith('{"at":')) { output += chunk; return true; }
    return real.call(process.stdout, chunk, ...rest as []);
  }) as typeof process.stdout.write;
  try { await work(log, metrics.render); } finally { process.stdout.write = real; }
  return output + metrics.render(); // the metrics endpoint is made from the same fields
}
const boom = (code?: string) => Object.assign(new Error(`failed on ${SECRET}`), { detail: CANARY, ...(code ? { code } : {}) });
const poolOf = (answer: (sql: string) => unknown[]) => {
  const query = async (sql: string) => ({ rows: answer(sql) });
  return { query, connect: async () => ({ query, release() {} }) };
};

test("intake: accepted, rejected and refused messages are logged without what they carried", async () => {
  const body = Buffer.from(`{"text":"${CANARY}","sender":{"email":"${CANARY}@example.test"}}`);
  const now = Math.floor(Date.now() / 1000);
  const headers: Record<string, string> = { ...signWebhook({ secret: SECRET, messageId: `m-${CANARY}`, timestamp: now, body }) };
  const connectionRow = { tenant_id: ID, channel: "webhook", secret_ref: "c", max_per_minute: 10 };
  const output = await captured(async (log) => {
    const send = (answer: (sql: string) => unknown[], request: Partial<Parameters<typeof ingest>[1]> = {}) => ingest(
      { ingressPool: poolOf(answer), mintToken: () => SECRET, secrets: async () => [SECRET], log, now: () => now },
      { connectionId: ID, headers, body, contentType: "application/json", ...request });
    const found = (sql: string) => sql.includes("app.inbound_connection") ? [connectionRow]
      : sql.includes("count(*)") ? [{ n: 0 }] : /INSERT INTO app\.(inbound_receipt|event)\b/.test(sql) ? [{ id: ID }] : [];
    assert.equal((await send(found)).kind, "accepted");
    assert.equal((await send(() => [])).kind, "unauthenticated"); // unknown connection
    assert.equal((await send(found, { headers: { ...headers, "content-type": CANARY }, body: Buffer.from(CANARY) })).kind, "unauthenticated");
    assert.equal((await send(found, { contentType: `text/${CANARY}` })).kind, "unsupported");
    const server = createHttpServer(createIngestHandler({ log, ingest: async () => { throw boom("ECONNRESET"); } }));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as { port: number };
    await fetch(`http://127.0.0.1:${port}/ingest/v1/webhooks/${ID}`,
      { method: "POST", headers: { "content-type": "application/json" }, body });
    server.close();
  });
  clean(output, ["ingest.accepted", "ingest.rejected", "ingest.failed"]);
});

test("console: a failure inside a request is logged as a code", async () => {
  const output = await captured(async (log) => {
    const server = createHttpServer(createConsoleHandler({ log, auth: async () => {},
      appPool: poolOf((sql) => { if (sql.includes("current_principal")) throw boom(); return []; }) }));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as { port: number };
    const res = await fetch(`http://127.0.0.1:${port}/api/customers?q=${CANARY}`, { headers: { authorization: `Bearer ${SECRET}` } });
    assert.equal(res.status, 500);
    server.close();
  });
  clean(output, ["console.failed"]);
});

test("delivery: a consumer that throws the message it was reading is retried, parked and completed without it in the log", async () => {
  const claim = (consumer: string, attempts = 1) => ({ tenant_id: ID, consumer, event_id: ID, attempts });
  const event = { id: ID, tenant_id: ID, type: "interaction.received", version: 1, data: { receiptId: ID, connectionId: ID,
    channel: "webhook", bodySha256: "0".repeat(64) } };
  const consumer = (name: string, handle: () => Promise<void>) => ({ name, accepts: { "interaction.received": [1] }, handle });
  const output = await captured(async (log) => {
    await relayOnce({ log, mintToken: () => SECRET,
      relayPool: poolOf((sql) => sql.includes("events.claim")
        ? [claim("fails"), claim("refused"), claim("works"), claim("spent", 99)] : [{}]),
      appPool: poolOf((sql) => sql.includes("FOR UPDATE") ? [{}] : sql.includes("FROM app.event ") ? [event] : []),
      consumers: [consumer("fails", async () => { throw boom(); }), consumer("refused", async () => { throw boom("23505"); }),
        consumer("works", async () => {}), consumer("spent", async () => {})] });
  });
  clean(output, ["event.retry", "event.parked", "event.processed"]);
});

test("AI work: provider errors, answers and faults are logged without the message, the key or what the provider said", async () => {
  const model = { id: "openai:m", provider: "openai", modelId: "m", state: "ACTIVE", providerState: "ACTIVE", capabilities: ["structured_output"],
    maxOutputTokens: 100, timeoutMs: 2000, inputPrice: 1, outputPrice: 1, retentionDays: 0, region: null,
    maxClassification: "sensitive", evaluationPassed: true };
  const answer = (sql: string): unknown[] =>
    sql.includes("SET status = 'running'") ? [{ id: ID, task: "triage", receiptId: ID, generation: 0, correlationId: ID }]
      : sql.includes("FROM app.ai_policy") ? [{ enabled: true, providers: ["openai"], maxClassification: "sensitive",
        maxRetentionDays: null, regions: [] }]
      : sql.includes("count(*)") ? [{ n: 0 }]
      : sql.includes("FROM ai.route") ? [{ version: 1, promptVersion: 1, models: [model.id], system: "sort it" }]
      : sql.includes("FROM ai.model") ? [model]
      : sql.includes("INSERT INTO app.ai_attempt") ? [{ id: ID }]
      : sql.includes("FROM app.inbound_receipt") ? [{ content_type: "application/json", body: Buffer.from(`{"text":"${CANARY}"}`) }] : [];
  // The real adapter, against a provider whose refusal quotes what it was sent, and one whose answer does.
  const replying = (status: number, body: unknown) => createProvider("openai", SECRET,
    async () => new Response(JSON.stringify(body), { status, headers: { "x-request-id": "r" } }));
  const providers: Provider[] = [
    replying(400, { error: { message: SECRET, code: CANARY } }),
    replying(200, { status: "completed", model: CANARY, output: [{ type: "message", content: [{ type: "output_text", text: CANARY }] }] }),
    replying(200, { status: CANARY, model: CANARY, output: [] }),
    { name: "openai", capabilities: new Set(), generate: async () => { throw new ProviderError("unavailable"); } },
    { name: "openai", capabilities: new Set(), generate: async () => { throw boom(); } },
  ];
  const output = await captured(async (log) => {
    for (const provider of providers) {
      const pool = poolOf((sql) => sql.includes("SELECT tenant_id FROM app.ai_task") ? [{ tenant_id: ID }] : answer(sql));
      await createAiRunner({ appPool: pool, contentPool: pool, maintenance: pool as never, mintToken: () => SECRET, log,
        providers: new Map<ProviderName, Provider>([["openai", provider]]) })();
    }
  });
  clean(output, ["ai.request", "ai.task_failed", "ai.run_failed"]);
});
