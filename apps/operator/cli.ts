// Platform operator commands for work that has stopped, legal holds and erasure of message content. Every write is made as a
// named operator with a live second-factor session, which the database checks.
import { closeSync, openSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
import { checkBackup, checkDatabase, checkHost, DATABASE_FACTS, NOT_OBSERVABLE, type Check } from "../../modules/governance/api/index.ts";
import { documentProblems, runPolicyTests, type PolicyDocument } from "../../modules/policy/api/index.ts";
import { env, pool } from "../shared/runtime.ts";
import { overage, tiered, total } from "../../modules/commercial/api/index.ts";
import { declarationProblems } from "../../modules/voice/api/index.ts";

const [command, ...args] = process.argv.slice(2);
const db = pool("mr_platform");
// only the first bytes of a backup are read
const readHead = (path: string) => {
  const head = Buffer.alloc(40), fd = openSync(path, "r");
  try { return head.subarray(0, readSync(fd, head, 0, head.length, 0)); } finally { closeSync(fd); }
};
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
  // ---- voice (MR-VCE). Off everywhere until a workspace is enabled here.
  voice: () => write(async (q) => {
    console.table(await q("SELECT code, category, adapter, state, health, regions FROM platform.voice_provider ORDER BY code"));
    console.table(await q("SELECT tenant_id, enabled, suspended, max_concurrent, reason, at FROM platform.voice_tenant ORDER BY at DESC"));
    console.table(await q(`SELECT DISTINCT ON (language, locale, provider, model_version, facet) language, locale, provider,
      model_version, facet, status, at FROM platform.voice_language ORDER BY language, locale, provider, model_version, facet, seq DESC`));
  }),
  // voice-enable <tenant> <on|off|suspend> <max concurrent calls> <reason>
  "voice-enable": () => {
    need(4);
    if (!["on", "off", "suspend"].includes(args[1]!)) throw new Error("say on, off or suspend");
    return write((q) => q("SELECT platform.voice_enable($1, $2, $3, $4, $5, $6)",
      [operator(), args[0], args[1] !== "off", Number(args[2]), args[1] === "suspend", args.slice(3).join(" ")]));
  },
  // voice-provider <code> <category> <adapter> <regions, comma list> <disabled|enabled|suspended> <capabilities.json> <reason>
  "voice-provider": () => {
    need(7);
    const capabilities = JSON.parse(readFileSync(args[5]!, "utf8"));
    const problems = declarationProblems(capabilities);
    if (problems.length > 0) throw new Error(problems.join("; "));
    return write((q) => q("SELECT platform.voice_set_provider($1, $2, $3, $4, $5, $6, $7, $8)", [operator(), args[0], args[1], args[2],
      JSON.stringify(capabilities), args[3]!.split(","), args[4], args.slice(6).join(" ")]));
  },
  // voice-qualify <language> <locale|-> <provider> <model> <facet> <declared|testing|qualified|suspended> <evidence> [limitations]
  "voice-qualify": () => {
    need(7);
    return write((q) => q("SELECT platform.voice_qualify($1, $2, $3, $4, $5, $6, $7, $8, $9)",
      [operator(), args[0], args[1] === "-" ? "" : args[1], args[2], args[3], args[4], args[5], args[6], args[7] ?? null]));
  },
  // voice-allocate <tenant> <type> <provider> <region> <reference>: a number or connection the platform holds for a workspace
  "voice-allocate": () => {
    need(5);
    return write(async (q) => console.table(await q("SELECT platform.voice_allocate($1, $2, $3, $4, $5, $6) AS resource",
      [operator(), args[0], args[1], args[2], args[3], args[4]])));
  },
  // voice-daily-limit <tenant> <calls a day> <reason>: the most a workspace may dial in 24 hours, whatever its settings
  "voice-daily-limit": () => {
    need(3);
    return write((q) => q("SELECT platform.voice_set_daily_limit($1, $2, $3, $4)", [operator(), args[0], Number(args[1]), args[2]]));
  },
  // voice-countries: where calls may be placed, and when
  "voice-countries": () => write(async (q) => console.table(await q(
    "SELECT country, prefix, cleared, open_hour, close_hour, weekdays, holidays, reference FROM platform.voice_destination ORDER BY country"))),
  // voice-country <code> <open> <close> <weekdays, 1=Monday> <holidays, comma list or -> <cleared|blocked> <review reference>
  "voice-country": () => {
    need(7);
    return write((q) => q("SELECT platform.voice_set_destination($1, $2, $3, $4, $5, $6, $7, $8)", [operator(), args[0],
      Number(args[1]), Number(args[2]), args[3]!.split(",").map(Number), args[4] === "-" ? [] : args[4]!.split(","),
      args[5] === "cleared", args[6]]));
  },
  // voice-problems: provisioning that failed, stopped or is not moving
  "voice-problems": () => write(async (q) => console.table(await q("SELECT * FROM platform.voice_problems($1)", [operator()]))),
  // analytics [days]: weekly totals across workspaces, only where at least five contributed
  analytics: () => write(async (q) => console.table(await q("SELECT * FROM platform.analytics_measures($1, $2)", [operator(), Number(args[0] ?? 90)]))),
  // analytics-usage [days]: volumes and calculated model cost per workspace
  "analytics-usage": () => write(async (q) => console.table(await q("SELECT * FROM platform.analytics_usage($1, $2)", [operator(), Number(args[0] ?? 30)]))),
  // analytics-health: measures that are old or did not reconcile
  "analytics-health": () => write(async (q) => console.table(await q("SELECT * FROM platform.analytics_health($1)", [operator()]))),
  // After a restore: see what is held and what must be reconciled, then release. Actions left "approved" or "executing" by
  // the restore may already have been sent: check each with the receiver before releasing.
  "recovery-status": () => write(async (q) => {
    console.table(await q("SELECT id, reason, placed_at, released_at FROM platform.recovery_hold ORDER BY id DESC LIMIT 5"));
    console.table(await q("SELECT kind, result, finished_at, restore_point_at, reference FROM platform.recovery_exercise ORDER BY finished_at DESC LIMIT 10"));
  }),
  // recovery-release <hold id> <what was reconciled>
  "recovery-release": () => write(async (q) => {
    await q("UPDATE platform.recovery_hold SET released_by = $2, release_note = $3 WHERE id = $1 AND released_at IS NULL",
      [Number(args[0]), operator(), args.slice(1).join(" ")]);
    console.log("released");
  }),
  // recovery-record <backup|restore_drill|restore|chaos|load> <passed|failed> <started> <finished> <restore point or -> <reference>
  "recovery-record": () => write(async (q) => {
    await q(`INSERT INTO platform.recovery_exercise (kind, result, started_at, finished_at, restore_point_at, reference, operator)
      VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [args[0], args[1], args[2], args[3], args[4] === "-" ? null : args[4], args.slice(5).join(" "), operator()]);
    console.log("recorded");
  }),
  incidents: () => write(async (q) => console.table(await q(
    "SELECT id, severity, capability, state, detected_at, title FROM platform.ops_incident ORDER BY opened_at DESC LIMIT 30"))),
  // incident-open <severity> <capability> <detected at> <title>
  "incident-open": () => write(async (q) => console.table(await q(
    `INSERT INTO platform.ops_incident (severity, capability, detected_at, title, operator) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [args[0], args[1], args[2], args.slice(3).join(" "), operator()]))),
  // incident-note <id> <kind> <text>
  "incident-note": () => write(async (q) => {
    await q("INSERT INTO platform.ops_incident_entry (incident_id, kind, note, operator) VALUES ($1, $2, $3, $4)",
      [args[0], args[1], args.slice(2).join(" "), operator()]);
  }),
  // incident-state <id> <triaged|mitigating|recovered|verified|closed>
  "incident-state": () => write(async (q) => {
    await q("UPDATE platform.ops_incident SET state = $2, state_by = $3 WHERE id = $1", [args[0], args[1], operator()]);
  }),
  // action-add <incident> <owner> <due date> <description>
  "action-add": () => write(async (q) => console.table(await q(
    `INSERT INTO platform.ops_action (incident_id, owner, due_on, description, operator) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [args[0], args[1], args[2], args.slice(3).join(" "), operator()]))),
  // action-done <action id> <evidence>
  "action-done": () => write(async (q) => {
    await q("UPDATE platform.ops_action SET evidence = $2, done_by = $3 WHERE id = $1", [args[0], args.slice(1).join(" "), operator()]);
  }),
  // security-check [backup file]: encryption and secrets as seen from this host. Outcomes are recorded as evidence.
  "security-check": () => write(async (q) => {
    const [facts] = await q(DATABASE_FACTS);
    const checks: Check[] = [
      ...checkHost({ env: process.env, platform: process.platform,
        file: (path) => { try { const s = statSync(path); return { size: s.size, mode: s.mode }; } catch { return undefined; } } }),
      ...checkDatabase(facts as { ssl: boolean | null; passwords: string }, process.env.PGHOST),
      ...(args[0] ? [checkBackup(readHead(args[0]))] : [{ check: "backup_encrypted", outcome: "not_checked", detail: "no backup file given" } as Check]),
      ...NOT_OBSERVABLE,
    ];
    const failed = checks.some((c) => c.outcome === "failed");
    await q("INSERT INTO platform.security_check (operator, result, checks) VALUES ($1, $2, $3)",
      [operator(), failed ? "failed" : "passed", JSON.stringify(checks.map((c) => ({ check: c.check, outcome: c.outcome })))]);
    console.table(checks);
    if (failed) process.exitCode = 1;
  }),
  // lifecycle-journal: everything erased and held, as JSON lines. Keep it outside the database: a restore needs it.
  "lifecycle-journal": () => write(async (q) => {
    for (const line of await q("SELECT kind, tenant_id, subject_id, at FROM platform.lifecycle_journal($1)", [operator()])) {
      process.stdout.write(`${JSON.stringify(line)}\n`);
    }
  }),
  // lifecycle-replay <journal file>: erases again, in a restored database, what the journal says was erased. Holds are
  // listed to be placed again; customer records are listed for a workspace administrator, whose permission erasure needs.
  "lifecycle-replay": async () => {
    const entries = readFileSync(args[0] ?? "", "utf8").split("\n").filter((l) => l.trim()).map(
      (l) => JSON.parse(l) as { kind: string; tenant_id: string; subject_id: string | null });
    let erased = 0;
    const failed: string[] = [];
    for (const e of entries.filter((x) => x.kind === "content_erasure")) {
      try {
        await write((q) => q("SELECT app.erase_content($1, $2, $3, $4)",
          [e.tenant_id, e.subject_id, operator(), "replayed from the lifecycle journal after a restore"]));
        erased += 1;
      } catch (error) {
        failed.push(`${e.tenant_id} ${e.subject_id}: ${(error as Error).message}`);
      }
    }
    console.log(`message bodies erased again: ${erased}; not erased: ${failed.length}`);
    for (const f of failed) console.log(f);
    console.table(entries.filter((x) => x.kind !== "content_erasure"));
    if (failed.length > 0) process.exitCode = 1;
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
  // ---- commercial (Phase 28). Amounts are whole numbers of the currency's smallest unit. ----
  // plan-draft <file.json>: {key, version, name, currency, billing, amountMinor, trialDays, limits:[{entitlement, limit, mode,
  // overageUnit, overageMinor}]}. Published by a second operator with plan-publish.
  "plan-draft": () => {
    need(1);
    const p = JSON.parse(readFileSync(args[0]!, "utf8"));
    return write(async (q) => {
      await q(`INSERT INTO commercial.plan (key, version, name, currency, billing, amount_minor, trial_days, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [p.key, p.version, p.name, p.currency, p.billing, String(p.amountMinor), p.trialDays ?? 0, operator()]);
      for (const l of p.limits ?? []) {
        await q(`INSERT INTO commercial.plan_limit (plan_key, plan_version, entitlement, limit_value, mode, overage_unit, overage_minor)
          VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [p.key, p.version, l.entitlement, l.limit === null ? null : String(l.limit), l.mode, String(l.overageUnit ?? 1), String(l.overageMinor ?? 0)]);
      }
      // prices: [{entitlement, model: "graduated" | "volume", tiers: [{upTo, unitMinor, flatMinor?}]}]; per seat is one open tier
      for (const x of p.prices ?? []) {
        await q("INSERT INTO commercial.plan_price (plan_key, plan_version, entitlement, model, tiers) VALUES ($1, $2, $3, $4, $5)",
          [p.key, p.version, x.entitlement, x.model, JSON.stringify(x.tiers)]);
      }
      console.log("drafted");
    });
  },
  plans: () => write(async (q) => {
    console.table(await q("SELECT key, version, name, currency, billing, amount_minor, trial_days, state FROM commercial.plan ORDER BY key, version"));
    console.table(await q("SELECT * FROM commercial.plan_limit ORDER BY plan_key, plan_version, entitlement"));
    console.table(await q("SELECT plan_key, plan_version, entitlement, model, tiers::text FROM commercial.plan_price ORDER BY 1, 2, 3"));
  }),
  "plan-publish": () => { need(2); return write((q) => q("UPDATE commercial.plan SET state = 'published', approved_by = $3 WHERE key = $1 AND version = $2",
    [args[0], Number(args[1]), operator()])); },
  "plan-retire": () => { need(2); return write((q) => q("UPDATE commercial.plan SET state = 'retired' WHERE key = $1 AND version = $2",
    [args[0], Number(args[1])])); },
  // plan-simulate <key> <version> <used.json: {"ai_tasks": 1200}>: what one period would cost, before tax. Charges nothing.
  "plan-simulate": () => {
    need(3);
    const used = JSON.parse(readFileSync(args[2]!, "utf8")) as Record<string, number>;
    return write(async (q) => {
      const [p] = await q("SELECT name, currency, billing, amount_minor, state FROM commercial.plan WHERE key = $1 AND version = $2", [args[0], Number(args[1])]);
      if (!p) throw new Error("no such plan version");
      const limits = await q("SELECT * FROM commercial.plan_limit WHERE plan_key = $1 AND plan_version = $2", [args[0], Number(args[1])]);
      const lines = limits.flatMap((l) => overage({ entitlement: String(l.entitlement), limit: l.limit_value === null ? null : BigInt(String(l.limit_value)),
        mode: l.mode as "hard" | "soft", overageUnit: BigInt(String(l.overage_unit)), overageMinor: BigInt(String(l.overage_minor)) },
        BigInt(used[String(l.entitlement)] ?? 0)) ?? []);
      for (const x of await q("SELECT entitlement, model, tiers FROM commercial.plan_price WHERE plan_key = $1 AND plan_version = $2",
        [args[0], Number(args[1])])) {
        lines.push(...tiered(String(x.entitlement), x.model as "graduated" | "volume", x.tiers as Parameters<typeof tiered>[2],
          BigInt(used[String(x.entitlement)] ?? 0)));
      }
      console.log(`${p.name} ${args[0]}:${args[1]} (${p.state}), one ${p.billing}, before tax, assuming the usage in ${args[2]}`);
      console.table([{ line: "plan", amount_minor: String(p.amount_minor) }, ...lines.map((l) => ({ line: l.description, amount_minor: l.amountMinor.toString() }))]);
      console.log(`total ${(BigInt(String(p.amount_minor)) + total(lines)).toString()} ${p.currency} (smallest unit)`);
    });
  },
  // ---- tax ----
  // tax-rate-add <country> <percent, e.g. 7.5> <starts YYYY-MM-DD> <name>, then tax-rate-approve <id> by another operator
  // ---- regions (Phase 29). One database serves one region; every opening, profile and assignment takes two operators.
  regions: () => write(async (q) => {
    console.table(await q("SELECT d.region AS this_database FROM platform.deployment_region d"));
    console.table(await q("SELECT id, location, state, evidence, updated_at FROM platform.region ORDER BY id"));
    console.table(await q("SELECT key, version, ai_regions, external_delivery, approved_by, note FROM platform.residency_profile ORDER BY key, version"));
    console.table(await q(`SELECT id, tenant_id, region, profile_key, profile_version, approved_at FROM platform.tenant_region
      WHERE superseded_at IS NULL ORDER BY tenant_id`));
  }),
  // region-add <id, e.g. eu-west> <location>
  "region-add": () => { need(2); return write((q) => q("INSERT INTO platform.region (id, location, requested_by) VALUES ($1, $2, $3)",
    [args[0], args.slice(1).join(" "), operator()])); },
  // region-state <id> <validating|active|...> [what was verified]: opening needs evidence and a second operator
  "region-state": () => { need(2); return write((q) => q(
    "UPDATE platform.region SET state = $2, approved_by = $3, evidence = coalesce($4, evidence) WHERE id = $1",
    [args[0], args[1], operator(), args.slice(2).join(" ") || null])); },
  // region-here <id>: which region this database is. Written once and never changed.
  "region-here": () => { need(1); return write((q) => q("INSERT INTO platform.deployment_region (region, operator) VALUES ($1, $2)",
    [args[0], operator()])); },
  // profile-add <key> <version> <ai regions, comma list or any> <external delivery yes|no> <note>
  "profile-add": () => { need(5); return write((q) => q(
    `INSERT INTO platform.residency_profile (key, version, ai_regions, external_delivery, note, requested_by)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [args[0], args[1], args[2] === "any" ? [] : args[2]!.split(","), args[3] === "yes", args.slice(4).join(" "), operator()])); },
  "profile-approve": () => { need(2); return write((q) => q(
    "UPDATE platform.residency_profile SET approved_by = $3 WHERE key = $1 AND version = $2", [args[0], args[1], operator()])); },
  // assign-region <tenant> <region> <profile> <version>, then assign-approve <assignment> by another operator
  "assign-region": () => { need(4); return write(async (q) => console.table(await q(
    `INSERT INTO platform.tenant_region (tenant_id, region, profile_key, profile_version, requested_by)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`, [args[0], args[1], args[2], args[3], operator()]))); },
  "assign-approve": () => { need(1); return write((q) => q("UPDATE platform.tenant_region SET approved_by = $2 WHERE id = $1",
    [args[0], operator()])); },
  "tax-rate-add": () => {
    need(4);
    const m = /^(\d{1,3})(?:\.(\d{1,4}))?$/.exec(args[1]!);
    if (!m) throw new Error("the rate is a percentage with at most four decimals");
    const ppm = Number(m[1]) * 10_000 + Number((m[2] ?? "").padEnd(4, "0"));
    return write(async (q) => console.table(await q(
      "INSERT INTO commercial.tax_rate (country, rate_ppm, starts_on, name, requested_by) VALUES ($1, $2, $3, $4, $5) RETURNING id",
      [args[0], ppm, args[2], args.slice(3).join(" "), operator()])));
  },
  "tax-rate-approve": () => { need(1); return write((q) => q("UPDATE commercial.tax_rate SET approved_by = $2 WHERE id = $1",
    [args[0], operator()])); },
  "tax-rates": () => write(async (q) => console.table(await q(
    "SELECT id, country, name, rate_ppm::numeric / 10000 AS percent, starts_on, approved_by IS NOT NULL AS approved FROM commercial.tax_rate ORDER BY country, starts_on"))),
  // account-tax <account> <standard|exempt|reverse_charge> <tax number or -> <why, with the evidence checked>
  "account-tax": () => { need(3); return write((q) => q(
    "UPDATE commercial.account SET tax_treatment = $2, tax_id = $3, tax_note = $4, changed_by = $5 WHERE id = $1",
    [args[0], args[1], args[2] === "-" ? null : args[2], args.slice(3).join(" ") || null, operator()])); },
  // seller-set <legal name> <address> <tax number or ->: who the invoices are from
  "seller-set": () => { need(3); return write((q) => q(
    `INSERT INTO commercial.seller (legal_name, address, tax_id, operator) VALUES ($1, $2, $3, $4)
     ON CONFLICT (only_row) DO UPDATE SET legal_name = EXCLUDED.legal_name, address = EXCLUDED.address, tax_id = EXCLUDED.tax_id,
       operator = EXCLUDED.operator`, [args[0], args[1], args[2] === "-" ? null : args[2], operator()])); },
  // tax-report [months]: tax on invoices less tax on credits, by month, country and currency. Not a tax return.
  "tax-report": () => write(async (q) => console.table(await q(
    `SELECT month, country, currency, status, sum(net)::text AS net, sum(tax)::text AS tax FROM (
       SELECT to_char(finalized_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month, tax_country AS country, currency, tax_status AS status,
         total_minor - tax_minor AS net, tax_minor AS tax, finalized_at AS at FROM commercial.invoice
         WHERE number IS NOT NULL AND state <> 'void' AND total_minor > 0
       UNION ALL SELECT to_char(c.approved_at AT TIME ZONE 'UTC', 'YYYY-MM'), i.tax_country, i.currency, i.tax_status,
         -(c.amount_minor - c.tax_minor), -c.tax_minor, c.approved_at FROM commercial.credit_note c
         JOIN commercial.invoice i ON i.id = c.invoice_id WHERE c.approved_by IS NOT NULL) x
     WHERE at >= date_trunc('month', now()) - make_interval(months => $1 - 1) GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4`,
    [Number(args[0] ?? 3)]))),
  // revenue [months] [file.csv]: per month and currency, in the smallest unit; currencies are never added together.
  // Recognised revenue excludes tax and follows the schedule written when each invoice was finalised.
  revenue: () => write(async (q) => {
    const months = Number(args[0] ?? 12);
    if (!Number.isInteger(months) || months < 1 || months > 120) throw new Error("months must be 1 to 120");
    const monthly = await q(`WITH money AS (
        SELECT finalized_at AS at, currency, total_minor AS invoiced, 0::bigint AS credited, 0::bigint AS collected, 0::bigint AS refunded
          FROM commercial.invoice WHERE number IS NOT NULL AND state <> 'void'
        UNION ALL SELECT c.approved_at, i.currency, 0, c.amount_minor, 0, 0 FROM commercial.credit_note c
          JOIN commercial.invoice i ON i.id = c.invoice_id WHERE c.approved_by IS NOT NULL
        UNION ALL SELECT confirmed_at, currency, 0, 0, amount_minor, 0 FROM commercial.payment WHERE confirmed_at IS NOT NULL
        UNION ALL SELECT refunded_at, currency, 0, 0, 0, amount_minor FROM commercial.payment WHERE refunded_at IS NOT NULL)
      SELECT to_char(date_trunc('month', at AT TIME ZONE 'UTC'), 'YYYY-MM') AS month, currency, sum(invoiced)::text AS invoiced,
        sum(credited)::text AS credited, sum(collected)::text AS collected, sum(refunded)::text AS refunded,
        (sum(collected) - sum(refunded))::text AS net_collected FROM money
      WHERE at >= date_trunc('month', now()) - make_interval(months => $1 - 1) GROUP BY 1, 2 ORDER BY 1, 2`, [months]);
    const owed = await q(`SELECT i.currency, count(*) AS open_invoices, count(*) FILTER (WHERE i.due_on < current_date) AS overdue,
        sum(i.total_minor - coalesce((SELECT sum(amount_minor) FROM commercial.payment p WHERE p.invoice_id = i.id AND p.state = 'confirmed'), 0)
          - coalesce((SELECT sum(amount_minor) FROM commercial.credit_note c WHERE c.invoice_id = i.id AND c.approved_by IS NOT NULL), 0))::text AS outstanding
      FROM commercial.invoice i WHERE i.state = 'open' GROUP BY 1`);
    const recurring = await q(`SELECT p.currency, s.plan_key, s.plan_version, s.state, count(*) AS subscriptions,
        sum(CASE p.billing WHEN 'year' THEN p.amount_minor / 12 ELSE p.amount_minor END)::text AS flat_fee_per_month
      FROM commercial.subscription s JOIN commercial.plan p ON p.key = s.plan_key AND p.version = s.plan_version
      WHERE s.state IN ('active', 'past_due', 'suspended', 'trialing') GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4`);
    // closed months are recognised; the running month is still being earned; later months are deferred
    const earned = await q(`SELECT to_char(month, 'YYYY-MM') AS month, currency, sum(amount_minor)::text AS revenue,
        CASE WHEN month < date_trunc('month', now() AT TIME ZONE 'UTC')::date THEN 'recognised'
             WHEN month = date_trunc('month', now() AT TIME ZONE 'UTC')::date THEN 'in progress' ELSE 'deferred' END AS status
      FROM commercial.revenue_entry WHERE month >= (date_trunc('month', now()) - make_interval(months => $1 - 1))::date
      GROUP BY commercial.revenue_entry.month, currency ORDER BY 1, 2`, [months]);
    console.log("Revenue without tax, by the month earned (usage not yet invoiced is not included):");
    console.table(earned);
    console.log("Invoiced (with tax), credited, collected and refunded, by month:");
    console.table(monthly);
    console.log("Still owed now:");
    console.table(owed);
    console.log("Booked: flat recurring fees now. Per-seat, tiered and overage charges are not included; suspended and trialing are shown apart.");
    console.table(recurring);
    if (args[1]) {
      const cells = ["month", "currency", "invoiced", "credited", "collected", "refunded", "net_collected"];
      const section = (names: string[], data: Record<string, unknown>[]) =>
        [names.join(","), ...data.map((r) => names.map((k) => String(r[k])).join(","))].join("\n") + "\n";
      writeFileSync(args[1], section(cells, monthly) + "\n" + section(["month", "currency", "revenue", "status"], earned), { flag: "wx" });
    }
  }),
  // account-create <legal name> <billing email> <country> <tenant> [more tenants]
  "account-create": () => {
    need(4);
    return write(async (q) => {
      const [a] = await q(`INSERT INTO commercial.account (legal_name, billing_email, country, created_by) VALUES ($1, $2, $3, $4) RETURNING id`,
        [args[0], args[1], args[2], operator()]);
      for (const tenant of args.slice(3)) {
        await q("INSERT INTO commercial.account_tenant (tenant_id, account_id, created_by) VALUES ($1, $2, $3)", [tenant, a!.id, operator()]);
      }
      console.log(a!.id);
    });
  },
  // account-auto-finalize <account> <on|off>: on only once the tax treatment for this customer is settled
  "account-auto-finalize": () => { need(2); return write((q) => q("UPDATE commercial.account SET auto_finalize = $2, changed_by = $3 WHERE id = $1",
    [args[0], args[1] === "on", operator()])); },
  invoices: () => write(async (q) => console.table(await q(`SELECT id, tenant_id, number, reason, state, currency, total_minor, due_on
    FROM commercial.invoice ORDER BY created_at DESC LIMIT 50`))),
  "invoice-lines": () => { need(1); return write(async (q) => console.table(await q(
    "SELECT line, kind, description, quantity, unit_minor, amount_minor, provenance FROM commercial.invoice_line WHERE invoice_id = $1 ORDER BY line", [args[0]]))); },
  "invoice-finalize": () => { need(1); return write((q) => q("UPDATE commercial.invoice SET state = 'open', finalized_by = $2 WHERE id = $1",
    [args[0], operator()])); },
  "invoice-void": () => { need(1); return write((q) => q("UPDATE commercial.invoice SET state = 'void', finalized_by = $2 WHERE id = $1",
    [args[0], operator()])); },
  // payment-manual <invoice> <amount> <what shows the money arrived>: a bank transfer or similar, outside any provider
  "payment-manual": () => {
    need(3);
    return write(async (q) => {
      const [p] = await q(`INSERT INTO commercial.payment (tenant_id, invoice_id, provider, amount_minor, currency, state, note, operator)
        SELECT tenant_id, id, 'manual', $2, currency, 'initiated', $3, $4 FROM commercial.invoice WHERE id = $1 RETURNING id`,
        [args[0], args[1], args.slice(2).join(" "), operator()]);
      if (!p) throw new Error("no such invoice");
      await q("UPDATE commercial.payment SET state = 'confirmed', operator = $2 WHERE id = $1", [p.id, operator()]);
    });
  },
  // payment-abandon <payment> <what the provider's records showed>: only after checking that no money moved
  "payment-abandon": () => { need(2); return write((q) => q(
    "UPDATE commercial.payment SET state = 'failed', note = $2, operator = $3 WHERE id = $1 AND state = 'unknown'",
    [args[0], args.slice(1).join(" "), operator()])); },
  // payment-refunded <payment>: records a refund already made at the provider; no money is moved from here
  "payment-refunded": () => { need(1); return write((q) => q("UPDATE commercial.payment SET state = 'refunded', operator = $2 WHERE id = $1",
    [args[0], operator()])); },
  // credit-request <invoice> <amount> <reason>, then credit-approve <credit> by another operator
  "credit-request": () => { need(3); return write(async (q) => console.table(await q(
    `INSERT INTO commercial.credit_note (tenant_id, invoice_id, amount_minor, reason, requested_by)
     SELECT tenant_id, id, $2, $3, $4 FROM commercial.invoice WHERE id = $1 RETURNING id`,
    [args[0], args[1], args.slice(2).join(" "), operator()]))); },
  "credit-approve": () => { need(1); return write((q) => q("UPDATE commercial.credit_note SET approved_by = $2 WHERE id = $1",
    [args[0], operator()])); },
  // grant-request <tenant> <entitlement> <limit|none> <from> <to> <reason>, then grant-approve <grant> by another operator
  "grant-request": () => { need(6); return write(async (q) => console.table(await q(
    `INSERT INTO commercial.entitlement_grant (tenant_id, entitlement, limit_value, starts_at, ends_at, reason, requested_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [args[0], args[1], args[2] === "none" ? null : args[2], args[3], args[4], args.slice(5).join(" "), operator()]))); },
  "grant-approve": () => { need(1); return write((q) => q("UPDATE commercial.entitlement_grant SET approved_by = $2 WHERE id = $1",
    [args[0], operator()])); },
  "grant-revoke": () => { need(1); return write((q) => q("UPDATE commercial.entitlement_grant SET revoked_at = now(), revoked_by = $2 WHERE id = $1",
    [args[0], operator()])); },
  // usage-correct <tenant> <event> <change, e.g. -1> <reason>: the original stays; the change is recorded beside it
  "usage-correct": () => { need(4); return write((q) => q("SELECT commercial.correct_usage($1, $2, $3, $4, $5)",
    [operator(), args[0], args[1], args[2], args.slice(3).join(" ")])); },
  // subscription-set <subscription> <active|suspended|cancelled> <reason>
  "subscription-set": () => { need(3); return write((q) => q("UPDATE commercial.subscription SET state = $2, reason = $3, changed_by = $4 WHERE id = $1",
    [args[0], args[1], args.slice(2).join(" "), operator()])); },
  "billing-exceptions": () => write(async (q) => console.table(await q(
    "SELECT id, tenant_id, kind, subject, detail, opened_at FROM commercial.billing_exception WHERE state = 'open' ORDER BY opened_at"))),
  // exception-close <id> <what was found and done>
  "exception-close": () => { need(2); return write((q) => q(
    "UPDATE commercial.billing_exception SET state = 'closed', resolution = $2, closed_by = $3 WHERE id = $1",
    [args[0], args.slice(1).join(" "), operator()])); },
  // Moving a workspace to another region: one asks, another approves (which stops it being served), then
  // tools/db/tenant_move.py copies and cuts over.
  // move-request <tenant> <from region> <to region> <reason>
  "move-request": () => { need(4); return write(async (q) => console.table(await q(
    "INSERT INTO platform.tenant_move (tenant_id, from_region, to_region, reason, requested_by) VALUES ($1, $2, $3, $4, $5) RETURNING id",
    [args[0], args[1], args[2], args.slice(3).join(" "), operator()]))); },
  "move-approve": () => { need(1); return write((q) => q(
    "UPDATE platform.tenant_move SET state = 'frozen', approved_by = $2 WHERE id = $1", [args[0], operator()])); },
  "move-abort": () => { need(1); return write((q) => q(
    "UPDATE platform.tenant_move SET state = 'aborted', approved_by = $2 WHERE id = $1", [args[0], operator()])); },
  moves: () => write(async (q) => console.table(await q(
    "SELECT id, tenant_id, from_region, to_region, state, updated_at FROM platform.tenant_move ORDER BY updated_at DESC LIMIT 50"))),
  // Marketplace review. app-review <app> <listed|rejected|suspended> <note>
  apps: () => write(async (q) => console.table(await q(
    "SELECT id, publisher_id, name, state, scopes, redirect_uris, description FROM platform.app ORDER BY updated_at DESC LIMIT 50"))),
  "app-review": () => { need(3); return write((q) => q(
    "UPDATE platform.app SET state = $2, review_note = $3, reviewed_by = $4 WHERE id = $1",
    [args[0], args[1], args.slice(2).join(" "), operator()])); },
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
