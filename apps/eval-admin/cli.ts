// Evaluation commands. The caller proves who they are with a live operator second-factor session; that person then acts in
// one evaluation workspace (MR_TENANT_ID) with the evaluation.* permissions their membership gives them there.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { withTenant } from "../../libs/tenant-context/src/with-tenant.ts";
import { costMicros, createProvider, type Provider, type TaskName } from "../../modules/ai-runtime/api/index.ts";
import { RULESET } from "../../modules/customer/api/index.ts";
import { ENGINE_VERSION } from "../../modules/policy/api/index.ts";
import { STRATEGY, type Purpose } from "../../modules/knowledge/api/index.ts";
import { adjudicate, agreement, annotate, approveVersion, cancelRun, casesOf, createRun, datasets, decideGate, deprecateVersion,
  DETERMINISTIC, execute, fromLegacy, limitsOf, loadScenarios, markdown, publishReport, REFERENCE, register, regressionFor,
  review, RUBRIC_VERSION, runOf, setBaseline, type Capability, type Deps, type Tx } from "../../modules/evaluation/api/index.ts";
import { env, observability, pool, tokenMinter } from "../shared/runtime.ts";
import { identityTarget, judge, MODEL_CAPABILITIES, modelTarget, policyTarget, retrievalTarget, type Model } from "./adapters.ts";

const [command, ...args] = process.argv.slice(2);
const OFFLINE = new Set(["convert", "scenarios"]);
const need = (n: number) => { if (args.length < n) throw new Error(`${command} needs ${n} arguments (see apps/eval-admin/cli.ts)`); };
const json = (file: string) => JSON.parse(readFileSync(file, "utf8")) as any;
const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));
const versionArg = (v: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Error("the version is a whole number");
  return n;
};
const { log } = observability("eval-admin");

async function connect() {
  const operator = env("MR_OPERATOR_ID"), tenant = env("MR_TENANT_ID");
  const platform = pool("mr_platform"), app = pool("mr_app"), mint = tokenMinter();
  type Query = (text: string, v?: unknown[]) => Promise<Record<string, any>[]>;
  async function asOperator<T>(work: (q: Query) => Promise<T>): Promise<T> {
    const client = await platform.connect();
    const q: Query = async (text, v) => (await client.query(text, v)).rows;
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
  await asOperator((q) => q("SELECT events.authenticate_operator($1)", [operator]));
  const inTenant = <T>(work: (tx: Tx) => Promise<T>) => withTenant(app, mint(tenant, operator), work);
  return { operator, inTenant, asOperator, end: () => Promise.all([platform.end(), app.end()]) };
}
type Session = Awaited<ReturnType<typeof connect>>;

// This repository is public. A held-out dataset is imported from outside it, or from the ignored private-datasets directory.
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
function datasetFile(file: string) {
  const document = json(file);
  if (document?.split === "held_out") {
    const inside = relative(realpathSync(ROOT), realpathSync(resolve(file)));
    const outside = isAbsolute(inside) || inside === ".." || inside.startsWith(`..${sep}`);
    if (!outside && !inside.startsWith(`private-datasets${sep}`)) {
      throw new Error("a held-out dataset is kept outside the repository, or in private-datasets/, and never committed");
    }
  }
  return document;
}

/** A registered, priced model of an enabled provider. Anything else is refused before a key is read. */
async function model(s: Session, id: string): Promise<{ model: Model; provider: Provider["name"] }> {
  const found = await s.asOperator(async (q) => (await q(
    `SELECT m.provider, m.model_id AS "modelId", m.state, m.max_output_tokens AS "maxOutputTokens", m.timeout_ms AS "timeoutMs",
       m.input_micros_per_mtok::float8 AS "inputPrice", m.output_micros_per_mtok::float8 AS "outputPrice",
       (SELECT v.state FROM ai.provider v WHERE v.id = m.provider) AS "providerState" FROM ai.model m WHERE m.id = $1`, [id]))[0]);
  if (!found) throw new Error(`no such model: ${id}`);
  if (["DISABLED", "REVOKED"].includes(found.state) || ["DISABLED", "RETIRED"].includes(found.providerState)) {
    throw new Error(`${id} may not be used: model ${found.state}, provider ${found.providerState}`);
  }
  if (found.inputPrice === null || found.outputPrice === null) throw new Error(`${id} has no price: a budget cannot be enforced`);
  return { provider: found.provider, model: { id, modelId: found.modelId, maxOutputTokens: found.maxOutputTokens,
    timeoutMs: found.timeoutMs, inputPrice: found.inputPrice, outputPrice: found.outputPrice } };
}

/** Counts what goes through a provider, so that it is recorded whether or not the run finishes. */
function metered(s: Session, m: Model, providerName: Provider["name"], task: string) {
  const inner = createProvider(providerName, readFileSync(env(`MR_AI_${providerName.toUpperCase()}_KEY_FILE`), "utf8").trim());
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
  const record = async () => {
    if (requests === 0) return;
    await s.asOperator((q) => q(`INSERT INTO ai.evaluation_spend (model, task, purpose, requests, input_tokens, output_tokens, cost_micros, unreported, operator)
      VALUES ($1, $2, 'evaluation', $3, $4, $5, $6, $7, $8)`,
    [m.id, task, requests, input, output, costMicros(input, output, m), unreported, s.operator]));
  };
  return { provider, record };
}

const promptText = (s: Session, task: string, version: unknown) => s.asOperator(async (q) => {
  const system = (await q("SELECT system FROM ai.prompt WHERE task = $1 AND version = $2", [task, version]))[0]?.system as string | undefined;
  if (!system) throw new Error(`no prompt version ${String(version)} for ${task}`);
  return system;
});
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const codeVersion = () => process.env.MR_CODE_VERSION ?? execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();

/** What is recorded with a run, so that it can be qualified later. */
async function settle(s: Session, capability: Capability, given: Record<string, any>): Promise<Record<string, unknown>> {
  const config: Record<string, unknown> = { ...given, capability, codeVersion: codeVersion(), runtime: process.version,
    evaluators: [DETERMINISTIC, REFERENCE] };
  if (MODEL_CAPABILITIES.has(capability)) {
    if (typeof given.model !== "string" || !Number.isInteger(given.promptVersion)) throw new Error("the configuration needs model and promptVersion");
    await model(s, given.model);
    config.promptSha256 = sha(await promptText(s, capability, given.promptVersion));
    if (given.judgeModel !== undefined) {
      if (given.judgeModel === given.model) throw new Error("a model does not judge its own answers");
      await model(s, given.judgeModel);
      config.rubricVersion = RUBRIC_VERSION;
    }
  } else {
    delete config.model;
    delete config.judgeModel;
    if (capability === "knowledge_retrieval") {
      config.retrievalStrategy = STRATEGY;
      config.purpose = given.purpose ?? "support";
    } else if (capability === "policy_decision") {
      config.engineVersion = ENGINE_VERSION;
    } else config.ruleset = RULESET;
  }
  limitsOf(config);
  return config;
}

async function perform(s: Session, runId: string) {
  const run = await s.inTenant((tx) => runOf(tx, runId));
  const meters: { record(): Promise<void> }[] = [];
  let deps: Deps;
  const base = { inTenant: s.inTenant, log };
  if (run.capability === "identity_decision") deps = { ...base, target: identityTarget };
  else if (run.capability === "policy_decision") deps = { ...base, target: policyTarget };
  else if (run.capability === "knowledge_retrieval") deps = { ...base, target: retrievalTarget(s.inTenant, run.config.purpose as Purpose) };
  else {
    const chosen = await model(s, run.config.model as string);
    const system = await promptText(s, run.capability, run.config.promptVersion);
    if (sha(system) !== run.config.promptSha256) throw new Error("the prompt is not the one this run was created with");
    const meter = metered(s, chosen.model, chosen.provider, run.capability);
    meters.push(meter);
    deps = { ...base, target: modelTarget(meter.provider, chosen.model, run.capability as TaskName, system) };
    if (typeof run.config.judgeModel === "string") {
      const second = await model(s, run.config.judgeModel);
      const judging = metered(s, second.model, second.provider, "judge");
      meters.push(judging);
      deps.judge = judge(judging.provider, second.model);
    }
  }
  try {
    const result = await execute(deps, runId);
    const { report, sha256 } = await s.inTenant((tx) => publishReport(tx, runId));
    print({ runId, ...result, totals: report.totals, criticalFailures: report.criticalFailures, warnings: report.warnings, reportSha256: sha256 });
    if (result.status !== "completed") process.exitCode = 2;
  } finally {
    for (const m of meters) await m.record();
  }
}

const offline: Record<string, () => unknown> = {
  // convert <modules/ai-runtime/config/x.dataset.json>: prints it in this contract
  convert: () => (need(1), print(fromLegacy(json(args[0]!)))),
  // scenarios [status]
  scenarios: () => {
    const { version, scenarios } = loadScenarios();
    console.log(`catalogue ${version}`);
    console.table(scenarios.filter((s) => !args[0] || s.status === args[0])
      .map((s) => ({ id: s.id, title: s.title, component: s.component, status: s.status, reason: s.reason ?? "" })));
  },
};

const commands: Record<string, (s: Session) => Promise<unknown>> = {
  // register <dataset.json>: a draft version
  register: (s) => (need(1), s.inTenant((tx) => register(tx, datasetFile(args[0]!))).then(print)),
  datasets: (s) => s.inTenant(datasets).then((r) => console.table(r)),
  // cases <dataset> <version>
  cases: async (s) => {
    need(2);
    const version = versionArg(args[1]!);
    // never printed to a terminal or a file: held-out cases are read on the review screen only
    if ((await s.inTenant(datasets)).some((d) => d.name === args[0] && d.split === "held_out")) {
      throw new Error("held-out cases are not exported");
    }
    print(await s.inTenant((tx) => casesOf(tx, args[0]!, version, "look")));
  },
  // annotate <dataset> <version> <case> <label.json> [note]
  annotate: (s) => (need(4), s.inTenant((tx) => annotate(tx, args[0]!, versionArg(args[1]!), args[2]!, json(args[3]!), args[4] ?? null))),
  // adjudicate <dataset> <version> <case> <label.json> <reason>
  adjudicate: (s) => (need(5), s.inTenant((tx) => adjudicate(tx, args[0]!, versionArg(args[1]!), args[2]!, json(args[3]!), args[4]!))),
  agreement: (s) => (need(2), s.inTenant((tx) => agreement(tx, args[0]!, versionArg(args[1]!))).then(print)),
  approve: (s) => (need(2), s.inTenant((tx) => approveVersion(tx, args[0]!, versionArg(args[1]!))).then(print)),
  deprecate: (s) => (need(2), s.inTenant((tx) => deprecateVersion(tx, args[0]!, versionArg(args[1]!)))),
  // run <dataset> <version> <config.json>: budgetMicros, and for a model model, promptVersion, judgeModel
  run: async (s) => {
    need(3);
    const version = versionArg(args[1]!);
    const found = (await s.inTenant(datasets)).find((d) => d.name === args[0] && d.version === version);
    if (!found) throw new Error("no such dataset version");
    const config = await settle(s, found.capability as Capability, json(args[2]!));
    const runId = await s.inTenant((tx) => createRun(tx, args[0]!, version, config));
    console.log(`run ${runId}`);
    await perform(s, runId);
  },
  resume: (s) => (need(1), perform(s, args[0]!)),
  cancel: (s) => (need(1), s.inTenant((tx) => cancelRun(tx, args[0]!))),
  // review <run> <case> <pass|fail> <note> [unsafe]
  review: (s) => {
    need(4);
    if (args[2] !== "pass" && args[2] !== "fail") throw new Error("say pass or fail");
    return s.inTenant((tx) => review(tx, args[0]!, args[1]!, args[2] as "pass" | "fail", args[3]!, args[4] === "unsafe"));
  },
  // report <run> [md]
  report: async (s) => {
    need(1);
    const { report, sha256 } = await s.inTenant((tx) => publishReport(tx, args[0]!));
    if (args[1] === "md") console.log(markdown(report)); else print({ sha256, report });
  },
  baseline: (s) => (need(2), s.inTenant((tx) => setBaseline(tx, args[0]!, args[1]!))),
  compare: (s) => (need(1), s.inTenant((tx) => regressionFor(tx, args[0]!)).then((r) => print(r ?? { error: "BASELINE_UNAVAILABLE" }))),
  // gate <run> <profile.json> <reason>. Exit code 2 unless the run passed.
  gate: async (s) => {
    need(3);
    const decision = await s.inTenant((tx) => decideGate(tx, args[0]!, json(args[1]!), args[2]!));
    print(decision);
    if (!decision.outcome.startsWith("PASS")) process.exitCode = 2;
  },
  // trust-workspace <yes|no> <reason>: whether this workspace's gate decisions may be used as publication evidence
  "trust-workspace": (s) => {
    need(2);
    if (args[0] !== "yes" && args[0] !== "no") throw new Error("say yes or no");
    return s.asOperator((q) => q(`INSERT INTO ai.evaluation_workspace (tenant_id, trusted, reason, operator) VALUES ($1, $2, $3, $4)
      ON CONFLICT (tenant_id) DO UPDATE SET trusted = EXCLUDED.trusted, reason = EXCLUDED.reason, operator = EXCLUDED.operator,
        updated_at = now()`, [env("MR_TENANT_ID"), args[0] === "yes", args[1], s.operator]));
  },
  // publish-evidence <gate-decision-id>: records a passing decision as the passed evaluation publication asks for. The database
  // takes model, task, prompt and figures from the decision's run and refuses anything that may not count. Publishing the
  // model or route stays a separate step (ai-admin), with its second person.
  "publish-evidence": async (s) => {
    need(1);
    print(await s.asOperator((q) => q(`INSERT INTO ai.evaluation (eval_tenant, eval_decision, operator) VALUES ($1, $2, $3)
      RETURNING id, model, task, prompt_version AS "promptVersion", dataset_version AS "datasetVersion", samples`,
    [env("MR_TENANT_ID"), args[0], s.operator])));
  },
};

let session: Session | undefined;
try {
  const all = [...Object.keys(commands), ...Object.keys(offline)];
  if (!command || !all.includes(command)) throw new Error(`commands: ${all.join(", ")}`);
  if (OFFLINE.has(command)) await offline[command]!();
  else {
    session = await connect();
    await commands[command]!(session);
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await session?.end();
}
