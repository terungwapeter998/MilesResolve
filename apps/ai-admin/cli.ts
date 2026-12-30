// Platform operator commands for the model registry. Every write is made as a named operator with a live second-factor session,
// which the database checks; there is no other way to change what models are used.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { costMicros, createProvider, evaluate, type Dataset, type Provider } from "../../modules/ai-runtime/api/index.ts";
import { TOOLS, validatePlan } from "../../modules/agent-runtime/api/index.ts";
import { scoreForEvaluation } from "../../modules/interpretation/api/index.ts";
import type { Answer } from "../../libs/interpretation/src/contract.ts";
import { env, pool } from "../shared/runtime.ts";

const [command, ...args] = process.argv.slice(2);
const operator = env("MR_OPERATOR_ID");
const db = pool("mr_platform");

async function write<T>(work: (q: (text: string, v?: unknown[]) => Promise<Record<string, any>[]>) => Promise<T>): Promise<T> {
  const client = await db.connect();
  const q = async (text: string, v?: unknown[]) => (await client.query(text, v)).rows;
  try {
    await client.query("BEGIN");
    await q("SELECT set_config('platform.session_id', $1, true), set_config('platform.session_secret', $2, true)",
      [env("MR_OPERATOR_SESSION_ID"), readFileSync(env("MR_OPERATOR_SESSION_SECRET_FILE"), "utf8").trim()]);
    const out = await work(q);
    await client.query("COMMIT");
    return out;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
// What a plan is scored on: whether it would be admitted, and what it chose. Null means the runtime would refuse it.
function planned(value: Record<string, unknown>): Record<string, unknown> | null {
  const steps = (value.steps as { tool: string; query: string }[]).map((s) =>
    ({ tool: s.tool, args: s.tool === "knowledge.search" ? { query: s.query } : {} }));
  const checked = validatePlan(JSON.stringify({ steps }), TOOLS, "support_reply", new Set());
  if (!checked.ok) return null;
  return { search: checked.steps.some((s) => s.tool.id === "knowledge.search"),
    context: checked.steps.some((s) => s.tool.id === "customer.context.read"),
    queries: checked.steps.map((s) => s.args.query ?? "").join(" ") };
}
/** Counts what the requests made through a provider spend, so it can be recorded whether or not the run finishes. */
function metered(inner: Provider) {
  let requests = 0, input = 0, output = 0, unreported = 0;
  const provider: Provider = { name: inner.name, capabilities: inner.capabilities, async generate(request, signal) {
    requests++;
    try {
      const r = await inner.generate(request, signal);
      if (r.usage) { input += r.usage.inputTokens; output += r.usage.outputTokens; } else unreported++;
      return r;
    } catch (error) {
      unreported++;
      throw error;
    }
  } };
  return { provider, record: async (model: string, task: string, purpose: "evaluation" | "probe",
    price: { inputPrice: number | null; outputPrice: number | null }) => {
    if (requests === 0) return;
    await write((q) => q(`INSERT INTO ai.evaluation_spend (model, task, purpose, requests, input_tokens, output_tokens, cost_micros, unreported, operator)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [model, task, purpose, requests, input, output, costMicros(input, output, price), unreported, operator]));
  } };
}
const need = (n: number) => { if (args.length < n) throw new Error(`${command} needs ${n} arguments (see deploy/README.md)`); };

const commands: Record<string, () => Promise<unknown>> = {
  "add-model": async () => {
    need(1);
    const models = JSON.parse(readFileSync(args[0]!, "utf8")) as Record<string, any>[];
    await write(async (q) => {
      for (const m of models) {
        await q(`INSERT INTO ai.model (id, provider, model_id, capabilities, max_output_tokens, timeout_ms, input_micros_per_mtok,
            output_micros_per_mtok, pricing_version, retention_days, region, max_classification, operator, reason, max_input_tokens)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) ON CONFLICT (id) DO NOTHING`,
        [`${m.provider}:${m.modelId}`, m.provider, m.modelId, m.capabilities, m.maxOutputTokens, m.timeoutMs, m.inputMicrosPerMtok,
          m.outputMicrosPerMtok, m.pricingVersion, m.retentionDays, m.region, m.maxClassification, operator, m.reason, m.maxInputTokens ?? null]);
      }
    });
  },
  // update-model <id> <changes.json> <reason>. A new price needs a new pricingVersion; the database checks that too.
  "update-model": () => (need(3), write(async (q) => {
    const columns: Record<string, string> = { capabilities: "capabilities", maxOutputTokens: "max_output_tokens", timeoutMs: "timeout_ms",
      inputMicrosPerMtok: "input_micros_per_mtok", outputMicrosPerMtok: "output_micros_per_mtok", pricingVersion: "pricing_version",
      retentionDays: "retention_days", region: "region", maxClassification: "max_classification", maxInputTokens: "max_input_tokens" };
    const changes = Object.entries(JSON.parse(readFileSync(args[1]!, "utf8")) as Record<string, unknown>);
    const unknown = changes.filter(([k]) => !Object.hasOwn(columns, k)).map(([k]) => k);
    if (unknown.length > 0 || changes.length === 0) throw new Error(`fields that can change: ${Object.keys(columns).join(", ")}`);
    const set = changes.map(([k], i) => `${columns[k]} = $${i + 4}, `).join("");
    const done = await q(`UPDATE ai.model SET ${set}reason = $2, operator = $3 WHERE id = $1 RETURNING id`,
      [args[0], args[2], operator, ...changes.map(([, v]) => v)]);
    if (done.length === 0) throw new Error("no such model");
  })),
  // correct <tenant-id> <attempt-id> <model-id> <YYYY-MM> <+/-dollars> <reference> <note>
  correct: () => (need(7), write(async (q) => {
    const [tenant, attempt, model, month, dollars, reference, note] = args as [string, string, string, string, string, string, string];
    const delta = Math.round(Number(dollars) * 1e6);
    if (!Number.isSafeInteger(delta) || delta === 0) throw new Error("give the difference from what was recorded, in dollars, and not zero");
    const made = await q(`INSERT INTO ai.usage_correction (tenant_id, attempt_id, model, month, delta_micros, reference, note, operator)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (tenant_id, attempt_id, reference) DO NOTHING RETURNING id`,
    [tenant, attempt, model, `${month}-01`, delta, reference, note, operator]);
    if (made.length > 0) return console.log("recorded");
    const [had] = await q(`SELECT delta_micros::float8 AS delta FROM ai.usage_correction
      WHERE tenant_id = $1 AND attempt_id = $2 AND reference = $3`, [tenant, attempt, reference]);
    console.log(`already recorded under this reference: $${had!.delta / 1e6}. Nothing changed.`);
  })),
  "set-state": () => (need(3), write((q) => q("UPDATE ai.model SET state = $2, reason = $3, operator = $4 WHERE id = $1 RETURNING id",
    [args[0], args[1], args[2], operator]).then((r) => { if (r.length === 0) throw new Error("no such model"); }))),
  "set-provider": () => (need(3), write((q) => q("UPDATE ai.provider SET state = $2, reason = $3, operator = $4 WHERE id = $1 RETURNING id",
    [args[0], args[1], args[2], operator]).then((r) => { if (r.length === 0) throw new Error("no such provider"); }))),
  "set-action": () => (need(3), write((q) => q("UPDATE ai.action_type SET state = $2, reason = $3, operator = $4 WHERE action = $1 RETURNING action",
    [args[0], args[1], args[2], operator]).then((r) => { if (r.length === 0) throw new Error("no such action"); }))),
  "set-endpoint": () => (need(6), write((q) => q(`INSERT INTO app.delivery_endpoint (tenant_id, connection_id, url, secret_ref, state, reason, operator)
    VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (tenant_id, connection_id)
    DO UPDATE SET url = $3, secret_ref = $4, state = $5, reason = $6, operator = $7, updated_at = now()`, [...args.slice(0, 6), operator]))),
  "set-tool": () => (need(3), write(async (q) => {
    if (args[1] !== "on" && args[1] !== "off") throw new Error("say on or off");
    await q(`INSERT INTO ai.tool_block (tool, blocked, reason, operator) VALUES ($1, $2, $3, $4)
      ON CONFLICT (tool) DO UPDATE SET blocked = $2, reason = $3, operator = $4`, [args[0], args[1] === "off", args[2], operator]);
  })),
  "retire-tool": () => (need(2), write((q) => q(`INSERT INTO ai.tool_block (tool, blocked, retired, reason, operator)
    VALUES ($1, true, true, $2, $3) ON CONFLICT (tool) DO UPDATE SET blocked = true, retired = true, reason = $2, operator = $3`,
    [args[0], args[1], operator]))),
  "add-agent-version": () => (need(5), write((q) => q(
    `INSERT INTO ai.agent_version (agent, version, purpose, tools, max_steps, max_duration_ms, operator, reason)
     VALUES ($1, (SELECT coalesce(max(version), 0) + 1 FROM ai.agent_version WHERE agent = $1), 'support_reply', $2, $3, $4, $5, $6)
     RETURNING version`, [args[0], args.slice(4), Number(args[1]), Number(args[2]), operator, args[3]])
    .then((r) => console.log(`version ${r[0]!.version}`)))),
  "set-agent": () => (need(4), write((q) => q("UPDATE ai.agent SET version = $2, state = $3, reason = $4, operator = $5 WHERE agent = $1 RETURNING agent",
    [args[0], Number(args[1]), args[2], args[3], operator]).then((r) => { if (r.length === 0) throw new Error("no such agent"); }))),
  "add-prompt": () => (need(3), write((q) => q("INSERT INTO ai.prompt (task, version, system, operator) VALUES ($1, $2, $3, $4)",
    [args[0], Number(args[1]), readFileSync(args[2]!, "utf8").trim(), operator]))),
  "set-route": () => (need(4), write(async (q) => {
    for (const model of args.slice(3)) {
      const proven = await q("SELECT 1 FROM ai.evaluation WHERE model = $1 AND task = $2 AND prompt_version = $3 AND passed",
        [model, args[0], Number(args[1])]);
      if (proven.length === 0) throw new Error(`${model} has no passed evaluation for ${args[0]} prompt ${args[1]}`);
    }
    await q(`INSERT INTO ai.route (task, version, prompt_version, models, operator, reason)
      VALUES ($1, (SELECT coalesce(max(version), 0) + 1 FROM ai.route WHERE task = $1), $2, $3, $4, $5)`,
    [args[0], Number(args[1]), args.slice(3), operator, args[2]]);
  })),
  // set-limit <platform|provider:name|model:id> <dollars|none> <reason>
  "set-limit": () => (need(3), write((q) => {
    const micros = args[1] === "none" ? null : Math.round(Number(args[1]) * 1e6);
    if (micros !== null && !(Number.isSafeInteger(micros) && micros >= 0)) throw new Error("give dollars, or none");
    return q(`INSERT INTO ai.spend_limit (scope, monthly_micros, reason, operator) VALUES ($1, $2, $3, $4)
      ON CONFLICT (scope) DO UPDATE SET monthly_micros = $2, reason = $3, operator = $4, updated_at = now()`,
    [args[0], micros, args[2], operator]);
  })),
  spend: () => write(async (q) => console.table(await q(
    `SELECT s.scope, to_char(s.month, 'YYYY-MM') AS month, s.micros / 1e6 AS dollars, l.monthly_micros / 1e6 AS limit
     FROM ai.spend s LEFT JOIN ai.spend_limit l ON l.scope = s.scope WHERE s.month >= date_trunc('month', now()) - interval '1 month'
     ORDER BY s.month DESC, s.scope`))),
  // What each provider did in the last day. It reports; disabling is the operator's decision (set-provider).
  health: () => write(async (q) => console.table(await q(
    `SELECT provider, sum(requests)::int AS requests, coalesce(sum(requests) FILTER (WHERE outcome <> 'ok'), 0)::int AS not_ok,
       coalesce(sum(requests) FILTER (WHERE outcome IN ('rate_limited', 'overloaded', 'unavailable', 'timeout')), 0)::int AS transient
     FROM ai.provider_hour WHERE hour >= now() - interval '1 day' GROUP BY provider ORDER BY provider`))),
  // reconcile <provider> <YYYY-MM> <invoice dollars> <note>
  reconcile: () => (need(4), write(async (q) => {
    const month = `${args[1]}-01`, invoice = Math.round(Number(args[2]) * 1e6);
    if (!Number.isSafeInteger(invoice) || invoice < 0) throw new Error("give the invoice total in dollars");
    const [r] = await q(`INSERT INTO ai.reconciliation (provider, month, invoice_micros, recorded_micros, note, operator)
      SELECT $1, $2::date, $3,
        coalesce((SELECT micros FROM ai.spend WHERE scope = 'provider:' || $1 AND month = $2::date), 0)
        + coalesce((SELECT sum(e.cost_micros) FROM ai.evaluation_spend e JOIN ai.model m ON m.id = e.model
                    WHERE m.provider = $1 AND date_trunc('month', e.at) = $2::date), 0), $4, $5
      RETURNING recorded_micros::float8 AS recorded`, [args[0], month, invoice, args[3], operator]);
    console.log(`recorded $${r!.recorded / 1e6}, invoiced $${invoice / 1e6}, difference $${(invoice - r!.recorded) / 1e6}`);
  })),
  evaluate: async () => {
    need(4);
    const [modelId, task, version, file] = args as [string, string, string, string];
    const data = JSON.parse(readFileSync(file, "utf8")) as Dataset;
    if (data.task !== task) throw new Error("the dataset is for another task");
    const { m, system } = await write(async (q) => ({
      m: (await q(`SELECT provider, model_id AS "modelId", max_output_tokens AS "maxOutputTokens", timeout_ms AS "timeoutMs",
        input_micros_per_mtok::float8 AS "inputPrice", output_micros_per_mtok::float8 AS "outputPrice" FROM ai.model WHERE id = $1`, [modelId]))[0],
      system: (await q("SELECT system FROM ai.prompt WHERE task = $1 AND version = $2", [task, Number(version)]))[0]?.system as string,
    }));
    if (!m || !system) throw new Error("no such model or prompt version");
    // Disabled means nothing is sent to it, synthetic data included.
    const state = await write(async (q) => (await q("SELECT state FROM ai.provider WHERE id = $1", [m.provider]))[0]?.state);
    if (state === "DISABLED" || state === "RETIRED") throw new Error(`the ${m.provider} provider is ${state.toLowerCase()}`);
    const key = readFileSync(env(`MR_AI_${String(m.provider).toUpperCase()}_KEY_FILE`), "utf8").trim();
    const meter = metered(createProvider(m.provider, key));
    let report;
    try {
      report = await evaluate(meter.provider, m as never, system, data,
        task === "interpret" ? (value, sent) => scoreForEvaluation(value as unknown as Answer, sent) : task === "agent_plan" ? planned : undefined); // real, billed requests
    } finally {
      await meter.record(modelId, task, "evaluation", m as never); // also when the run stops part way
    }
    const code = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
    await write((q) => q(`INSERT INTO ai.evaluation (model, task, prompt_version, dataset_version, code_version, samples, metrics, passed, operator)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [modelId, task, Number(version), data.version, process.env.MR_CODE_VERSION ?? code,
      report.samples, JSON.stringify({ ...report.metrics, failures: report.failures.slice(0, 50) }), report.passed, operator]));
    console.log(JSON.stringify(report, null, 2));
    if (!report.passed) process.exitCode = 2;
  },
  // Everything a change needs, applied together or not at all. Prompts are immutable and a route is the only pointer, so a
  // task sees either the old configuration or the new one.
  publish: async () => {
    need(2);
    const bundle = JSON.parse(readFileSync(args[0]!, "utf8")) as { prompts?: { task: string; version: number; system: string }[];
      routes: { task: string; promptVersion: number; models: string[] }[] };
    await write(async (q) => {
      for (const p of bundle.prompts ?? []) {
        await q("INSERT INTO ai.prompt (task, version, system, operator) VALUES ($1, $2, $3, $4)", [p.task, p.version, p.system, operator]);
      }
      for (const r of bundle.routes) {
        for (const model of r.models) {
          const proven = await q(`SELECT 1 FROM ai.evaluation WHERE model = $1 AND task = $2 AND prompt_version = $3 AND passed`,
            [model, r.task, r.promptVersion]);
          if (proven.length === 0) throw new Error(`${model} has no passed evaluation for ${r.task} prompt ${r.promptVersion}: nothing was published`);
        }
        await q(`INSERT INTO ai.route (task, version, prompt_version, models, operator, reason)
          VALUES ($1, (SELECT coalesce(max(version), 0) + 1 FROM ai.route WHERE task = $1), $2, $3, $4, $5)`,
        [r.task, r.promptVersion, r.models, operator, args[1]]);
      }
    });
  },
  "rollback-route": () => (need(3), write(async (q) => {
    const made = await q(`INSERT INTO ai.route (task, version, prompt_version, models, operator, reason)
      SELECT task, (SELECT max(version) + 1 FROM ai.route WHERE task = $1), prompt_version, models, $3, $4
      FROM ai.route WHERE task = $1 AND version = $2 RETURNING version`, [args[0], Number(args[1]), operator, args[2]]);
    if (made.length === 0) throw new Error("no such route version");
  })),
  // One small synthetic request: does this provider, with this key, still answer in the shape the adapter expects?
  probe: async () => {
    need(1);
    const m = await write(async (q) => (await q(`SELECT provider, model_id AS "modelId", timeout_ms AS "timeoutMs",
      input_micros_per_mtok::float8 AS "inputPrice", output_micros_per_mtok::float8 AS "outputPrice" FROM ai.model WHERE id = $1`, [args[0]]))[0]);
    if (!m) throw new Error("no such model");
    const state = await write(async (q) => (await q("SELECT state FROM ai.provider WHERE id = $1", [m.provider]))[0]?.state);
    if (state === "DISABLED" || state === "RETIRED") throw new Error(`the ${m.provider} provider is ${state.toLowerCase()}`);
    const meter = metered(createProvider(m.provider, readFileSync(env(`MR_AI_${String(m.provider).toUpperCase()}_KEY_FILE`), "utf8").trim()));
    try {
      const r = await meter.provider.generate({ model: m.modelId, system: "Answer with the requested JSON only.", input: "Set ok to true.",
        maxOutputTokens: 200, schema: { name: "probe", schema: { type: "object", properties: { ok: { type: "boolean" } },
          required: ["ok"], additionalProperties: false } } }, AbortSignal.timeout(m.timeoutMs));
      let shaped = false;
      try { shaped = (JSON.parse(r.text) as { ok?: unknown }).ok === true; } catch { /* reported below */ }
      console.log(JSON.stringify({ finish: r.finish, shaped, usageReported: r.usage !== null, model: r.model, requestId: r.requestId !== null }, null, 2));
      if (r.finish !== "complete" || !shaped || r.usage === null) process.exitCode = 2;
    } finally {
      await meter.record(args[0]!, "probe", "probe", m as never);
    }
  },
  show: async () => write(async (q) => console.log(JSON.stringify({
    providers: await q("SELECT id, state, reason FROM ai.provider ORDER BY id"),
    agents: await q("SELECT a.agent, a.version, a.state, v.tools, v.max_steps, v.max_duration_ms FROM ai.agent a JOIN ai.agent_version v USING (agent, version)"),
    blockedTools: await q("SELECT tool, retired, reason FROM ai.tool_block WHERE blocked"),
    models: await q("SELECT id, state, retention_days, max_classification, pricing_version FROM ai.model ORDER BY id"),
    routes: await q("SELECT DISTINCT ON (task) task, version, prompt_version, models FROM ai.route ORDER BY task, version DESC"),
    capabilities: await q("SELECT model, capability, verified FROM ai.model_capability ORDER BY model, capability"),
    evaluationSpend: await q("SELECT model, purpose, sum(requests)::int AS requests, sum(cost_micros)::float8 AS cost_micros, sum(unreported)::int AS unreported FROM ai.evaluation_spend GROUP BY model, purpose"),
    evaluations: await q("SELECT model, task, prompt_version, dataset_version, passed, at FROM ai.evaluation ORDER BY id DESC LIMIT 20"),
  }, null, 2))),
};

try {
  const run = command && Object.hasOwn(commands, command) ? commands[command] : undefined;
  if (!run) throw new Error(`commands: ${Object.keys(commands).join(", ")}`);
  await run();
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await db.end();
}
