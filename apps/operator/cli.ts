// Platform operator commands for work that has stopped, legal holds and erasure of message content. Every write is made as a
// named operator with a live second-factor session, which the database checks.
import { readFileSync } from "node:fs";
import { documentProblems, runPolicyTests, type PolicyDocument } from "../../modules/policy/api/index.ts";
import { env, pool } from "../shared/runtime.ts";

const [command, ...args] = process.argv.slice(2);
const db = pool("mr_platform");
const operator = () => env("MR_OPERATOR_ID");
type Query = (text: string, v?: unknown[]) => Promise<Record<string, unknown>[]>;

async function write<T>(work: (q: Query) => Promise<T>): Promise<T> {
  const client = await db.connect();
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
const need = (n: number) => { if (args.length < n) throw new Error(`${command} needs ${n} arguments (see apps/operator/cli.ts)`); };
const resolveParked = (action: "redrive" | "skip") => () => {
  need(4); // <tenant> <consumer> <event> <reason>
  return write((q) => q("SELECT events.resolve_parked($1, $2, $3, $4, $5, $6)", [args[0], args[1], args[2], action, operator(), args[3]]));
};

const commands: Record<string, () => Promise<unknown>> = {
  // retention: the periods in force
  retention: () => write(async (q) => console.table(await q("SELECT class, days, operator, reason, updated_at FROM retention.setting ORDER BY class"))),
  // set-retention <ai_content|audit|events|sessions|idempotency|evaluation|decisions> <days|off> <reason>. Older data is removed for good.
  "set-retention": () => {
    need(3);
    const days = args[1] === "off" ? null : Number(args[1]);
    if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= 36500)) throw new Error("days must be a whole number from 1 to 36500, or off");
    return write((q) => q(`INSERT INTO retention.setting (class, days, operator, reason) VALUES ($1, $2, $3, $4)
      ON CONFLICT (class) DO UPDATE SET days = EXCLUDED.days, operator = EXCLUDED.operator, reason = EXCLUDED.reason`,
      [args[0], days, operator(), args[2]]));
  },
  // parked [tenant]
  parked: () => write(async (q) => console.table(await q(
    `SELECT tenant_id, consumer, event_id, attempts, last_error, first_failed_at, last_failed_at FROM app.event_delivery
     WHERE state = 'parked' AND ($1::uuid IS NULL OR tenant_id = $1) ORDER BY first_failed_at LIMIT 200`, [args[0] ?? null]))),
  redrive: resolveParked("redrive"),
  skip: resolveParked("skip"),
  // backfill <tenant> <consumer> <since, ISO date> <reason>
  backfill: () => {
    need(4);
    return write((q) => q(`INSERT INTO app.event_backfill (tenant_id, consumer, since, operator, db_user, reason)
      VALUES ($1, $2, $3, $4, session_user, $5)`, [args[0], args[1], args[2], operator(), args[3]]));
  },
  // hold <tenant> <receipt> <reason>
  hold: () => {
    need(3);
    return write((q) => q(`INSERT INTO app.content_hold (tenant_id, receipt_id, operator, db_user, reason)
      VALUES ($1, $2, $3, session_user, $4)`, [args[0], args[1], operator(), args[2]]));
  },
  // release <tenant> <hold>
  release: () => {
    need(2);
    return write(async (q) => {
      const done = await q(`UPDATE app.content_hold SET released_at = now(), released_by = $3
        WHERE tenant_id = $1 AND id = $2 AND released_at IS NULL RETURNING id`, [args[0], args[1], operator()]);
      if (done.length === 0) throw new Error("no such active hold");
    });
  },
  // holds <tenant>
  holds: () => {
    need(1);
    return write(async (q) => console.table(await q(
      "SELECT id, receipt_id, operator, reason, at, released_at FROM app.content_hold WHERE tenant_id = $1 ORDER BY at DESC LIMIT 200", [args[0]])));
  },
  // platform-policies: every platform decision policy version and its state
  "platform-policies": () => write(async (q) => console.table(await q(
    `SELECT policy_key, version, state, decision_type, layer, effective_from, effective_to, author, operator
     FROM ai.platform_policy_version ORDER BY policy_key, version DESC LIMIT 200`))),
  // platform-policy-draft <policy.json> <reason>: checks the document and its own cases, then stores a draft
  "platform-policy-draft": () => {
    need(2);
    const document = JSON.parse(readFileSync(args[0]!, "utf8")) as PolicyDocument;
    const problems = documentProblems(document, "platform");
    if (problems.length > 0) throw new Error(problems.join("\n"));
    const tested = runPolicyTests({ owner: "platform", key: document.key, version: 0, sha256: "unsaved", document });
    if (!tested.passed) throw new Error(`its cases do not pass:\n${JSON.stringify(tested, null, 2)}`);
    return write(async (q) => console.table(await q(
      `INSERT INTO ai.platform_policy_version (policy_key, version, decision_type, layer, document, sha256, author, operator, reason)
       VALUES ($1, 0, $2, $3, $4, '', $5, $5, $6) RETURNING policy_key, version`,
      [document.key, document.decisionType, document.layer, JSON.stringify(document), operator(), args[1]])));
  },
  // platform-policy <key> <version> <approve|publish|suspend|resume|retire> <reason>. Approval, then publication, each by an
  // operator other than the author.
  "platform-policy": () => {
    need(4);
    const state = ({ approve: "approved", publish: "published", suspend: "suspended", resume: "published", retire: "retired" } as
      Record<string, string>)[args[2]!];
    if (!state) throw new Error("say approve, publish, suspend, resume or retire");
    return write(async (q) => {
      // its cases run with this engine before it is approved and again before it goes live
      if (args[2] === "approve" || args[2] === "publish") {
        const found = (await q("SELECT document, sha256 FROM ai.platform_policy_version WHERE policy_key = $1 AND version = $2",
          [args[0], Number(args[1])]))[0] as { document: PolicyDocument; sha256: string } | undefined;
        if (!found || !runPolicyTests({ owner: "platform", key: args[0]!, version: Number(args[1]), ...found }).passed) {
          throw new Error("no such version, or its cases do not pass with this engine");
        }
      }
      const done = await q(`UPDATE ai.platform_policy_version SET state = $3, operator = $4, reason = $5
        WHERE policy_key = $1 AND version = $2 RETURNING version`, [args[0], Number(args[1]), state, operator(), args[3]]);
      if (done.length === 0) throw new Error("no such version");
    });
  },
  // erase <tenant> <receipt> <reason>. Refused while the content is on hold.
  erase: () => {
    need(3);
    return write((q) => q("SELECT app.erase_content($1, $2, $3, $4)", [args[0], args[1], operator(), args[2]]));
  },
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
