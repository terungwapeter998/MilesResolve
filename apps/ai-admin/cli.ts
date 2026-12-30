// Platform operator commands for the model registry. Every write is made as a named operator with a live second-factor session,
// which the database checks; there is no other way to change what models are used.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createProvider, evaluate, type Dataset } from "../../modules/ai-runtime/api/index.ts";
import { TOOLS, validatePlan } from "../../modules/agent-runtime/api/index.ts";
import { score } from "../../modules/interpretation/api/index.ts";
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
  "set-route": () => (need(4), write((q) => q(
    `INSERT INTO ai.route (task, version, prompt_version, models, operator, reason)
     VALUES ($1, (SELECT coalesce(max(version), 0) + 1 FROM ai.route WHERE task = $1), $2, $3, $4, $5)`,
    [args[0], Number(args[1]), args.slice(3), operator, args[2]]))),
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
    const report = await evaluate(createProvider(m.provider, key), m as never, system, data,
      task === "interpret" ? (value, sent) => score(value as unknown as Answer, sent) : task === "agent_plan" ? planned : undefined); // real, billed requests
    const code = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
    await write((q) => q(`INSERT INTO ai.evaluation (model, task, prompt_version, dataset_version, code_version, samples, metrics, passed, operator)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [modelId, task, Number(version), data.version, process.env.MR_CODE_VERSION ?? code,
      report.samples, JSON.stringify({ ...report.metrics, failures: report.failures.slice(0, 50) }), report.passed, operator]));
    console.log(JSON.stringify(report, null, 2));
    if (!report.passed) process.exitCode = 2;
  },
  show: async () => write(async (q) => console.log(JSON.stringify({
    providers: await q("SELECT id, state, reason FROM ai.provider ORDER BY id"),
    agents: await q("SELECT a.agent, a.version, a.state, v.tools, v.max_steps, v.max_duration_ms FROM ai.agent a JOIN ai.agent_version v USING (agent, version)"),
    blockedTools: await q("SELECT tool, retired, reason FROM ai.tool_block WHERE blocked"),
    models: await q("SELECT id, state, retention_days, max_classification, pricing_version FROM ai.model ORDER BY id"),
    routes: await q("SELECT DISTINCT ON (task) task, version, prompt_version, models FROM ai.route ORDER BY task, version DESC"),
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
