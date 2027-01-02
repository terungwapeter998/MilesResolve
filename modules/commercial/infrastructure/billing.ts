// The billing worker's jobs, run as mr_maintenance. Each step is one database transaction; calls to a provider are made
// between transactions, never inside one.
import { overage, planLine, proration, tiered, total, type Limit, type Line, type Tier } from "../domain/money.ts";
import { readEvent, verifySignature, type Provider, type ProviderName } from "./providers.ts";

export interface Db { query(text: string, params?: unknown[]): Promise<unknown> }
export interface Deps {
  db: Db;
  transaction<T>(work: (db: Db) => Promise<T>): Promise<T>;
  providers: Map<ProviderName, Provider>;
  signingSecrets(provider: ProviderName): Promise<string[]>;
  returnUrl: string;
  log(name: string, fields?: Record<string, string | number>): void;
  now?: () => Date;
}
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;

interface Plan { key: string; version: number; name: string; currency: string; billing: string; amount: string; trialDays: number }
const planOf = async (db: Db, key: string, version: number) => rows<Plan>(await db.query(
  `SELECT key, version, name, currency, billing, amount_minor AS amount, trial_days AS "trialDays" FROM commercial.plan
   WHERE key = $1 AND version = $2 AND state = 'published'`, [key, version]))[0];

export const exception = (db: Db, tenant: string, kind: string, subject: string, detail: string) => db.query(
  `INSERT INTO commercial.billing_exception (tenant_id, kind, subject, detail) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
  [tenant, kind, subject, detail.slice(0, 300)]);

/** One draft invoice, with its lines, for a subscription. A second for the same reason and period is not made. */
async function draft(db: Db, s: { id: string; tenant: string; account: string }, reason: string, currency: string,
  from: Date, to: Date, lines: Line[]) {
  const made = rows<{ id: string }>(await db.query(
    `INSERT INTO commercial.invoice (tenant_id, account_id, subscription_id, reason, period_start, period_end, currency, total_minor)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (subscription_id, reason, period_start) DO NOTHING RETURNING id`,
    [s.tenant, s.account, s.id, reason, from, to, currency, total(lines).toString()]))[0];
  if (!made) return;
  for (const [i, l] of lines.entries()) {
    await db.query(`INSERT INTO commercial.invoice_line (tenant_id, invoice_id, line, kind, description, quantity, unit_minor, amount_minor, provenance)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [s.tenant, made.id, i + 1, l.kind, l.description.slice(0, 200),
      l.quantity.toString(), l.unitMinor.toString(), l.amountMinor.toString(), JSON.stringify(l.provenance)]);
  }
  await db.query(`UPDATE commercial.invoice SET state = 'open' WHERE id = $1
    AND (SELECT auto_finalize FROM commercial.account WHERE id = $2) AND commercial.tax_ready($1)`, [made.id, s.account]);
}

interface Request { id: string; tenant: string; kind: string; planKey: string | null; planVersion: number | null;
  invoiceId: string | null; provider: ProviderName | null }

async function carryOut(db: Db, r: Request, now: Date): Promise<string> {
  const account = rows<{ id: string }>(await db.query("SELECT account_id AS id FROM commercial.account_tenant WHERE tenant_id = $1", [r.tenant]))[0];
  if (!account) return "no commercial account: ask the platform operator";
  const live = rows<{ id: string; state: string; planKey: string; planVersion: number; from: Date; to: Date }>(await db.query(
    `SELECT id, state, plan_key AS "planKey", plan_version AS "planVersion", period_start AS "from", period_end AS "to"
     FROM commercial.subscription WHERE tenant_id = $1 AND state NOT IN ('cancelled', 'expired') FOR UPDATE`, [r.tenant]))[0];
  if (r.kind === "cancel" || r.kind === "resume") {
    if (!live) return "no subscription";
    if (r.kind === "cancel" && live.state === "pending_payment") {
      await db.query("UPDATE commercial.subscription SET state = 'cancelled', reason = 'withdrawn before payment' WHERE id = $1", [live.id]);
      await db.query(`UPDATE commercial.invoice i SET state = 'void' WHERE i.subscription_id = $1 AND i.state IN ('draft', 'open')
        AND NOT EXISTS (SELECT 1 FROM commercial.payment p WHERE p.invoice_id = i.id AND p.state NOT IN ('failed'))`, [live.id]);
    } else await db.query("UPDATE commercial.subscription SET cancel_at_period_end = $2 WHERE id = $1", [live.id, r.kind === "cancel"]);
    return "";
  }
  const plan = r.planKey && r.planVersion ? await planOf(db, r.planKey, r.planVersion) : undefined;
  if (!plan) return "that plan is not on sale";
  // an earlier version stays published for those already on it; nobody newly takes it
  if (rows(await db.query("SELECT 1 FROM commercial.plan WHERE key = $1 AND version > $2 AND state = 'published'",
    [plan.key, plan.version])).length > 0) return "a newer version of that plan is on sale: choose it";
  if (r.kind === "subscribe") {
    if (live) return "already subscribed: change the plan instead";
    const trial = plan.trialDays > 0 && rows(await db.query(
      "SELECT 1 FROM commercial.subscription WHERE account_id = $1 AND trial_used", [account.id])).length === 0;
    const end = trial ? new Date(now.getTime() + plan.trialDays * 86_400_000)
      : rows<{ at: Date }>(await db.query("SELECT commercial.boundary_after($1, $2, $1) AS at", [now, plan.billing]))[0]!.at;
    const made = rows<{ id: string }>(await db.query(
      `INSERT INTO commercial.subscription (tenant_id, account_id, plan_key, plan_version, state, anchor, period_start, period_end, trial_used, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $8, 'requested by the workspace') RETURNING id`,
      [r.tenant, account.id, plan.key, plan.version, trial ? "trialing" : "pending_payment", now, end, trial]))[0]!;
    if (!trial) await draft(db, { id: made.id, tenant: r.tenant, account: account.id }, "first", plan.currency, now, end,
      [planLine(plan.name, `${plan.key}:${plan.version}`, BigInt(plan.amount), now, end)]);
    return "";
  }
  // change of plan
  if (!live || !["active", "trialing"].includes(live.state)) return "the subscription must be active and paid";
  const current = (await rows<Plan>(await db.query(
    "SELECT currency, billing, amount_minor AS amount FROM commercial.plan WHERE key = $1 AND version = $2", [live.planKey, live.planVersion])))[0]!;
  if (current.currency !== plan.currency || current.billing !== plan.billing) return "same currency and billing interval only";
  const more = BigInt(plan.amount) > BigInt(current.amount);
  if (more || live.state === "trialing") {
    await db.query(`UPDATE commercial.subscription SET plan_key = $2, plan_version = $3, next_plan_key = NULL, next_plan_version = NULL,
      reason = 'upgraded by the workspace' WHERE id = $1`, [live.id, plan.key, plan.version]);
    const amount = live.state === "trialing" ? 0n : proration(BigInt(current.amount), BigInt(plan.amount), live.from, live.to, now);
    if (amount > 0n) await draft(db, { id: live.id, tenant: r.tenant, account: account.id }, "upgrade", plan.currency, now, live.to,
      [{ kind: "proration", description: `Change to ${plan.name} for the rest of the period`, quantity: 1n, unitMinor: amount,
        amountMinor: amount, provenance: { from: `${live.planKey}:${live.planVersion}`, to: `${plan.key}:${plan.version}`, at: now.toISOString() } }]);
  } else {
    await db.query("UPDATE commercial.subscription SET next_plan_key = $2, next_plan_version = $3 WHERE id = $1", [live.id, plan.key, plan.version]);
  }
  return "";
}

async function startPayment(deps: Deps, r: Request): Promise<string> {
  const provider = r.provider && deps.providers.get(r.provider);
  if (!provider || !r.provider) return "that way of paying is not set up";
  const open = await deps.transaction(async (db) => {
    const inv = rows<{ amount: string; currency: string; email: string; number: string }>(await db.query(
      `SELECT i.total_minor - coalesce((SELECT sum(amount_minor) FROM commercial.payment p WHERE p.invoice_id = i.id AND p.state = 'confirmed'), 0)
         - coalesce((SELECT sum(amount_minor) FROM commercial.credit_note c WHERE c.invoice_id = i.id AND c.approved_by IS NOT NULL), 0) AS amount,
         i.currency, a.billing_email AS email, i.number FROM commercial.invoice i JOIN commercial.account a ON a.id = i.account_id
       WHERE i.id = $1 AND i.tenant_id = $2 AND i.state = 'open' FOR UPDATE OF i`, [r.invoiceId, r.tenant]))[0];
    if (!inv || BigInt(inv.amount) <= 0n) return "nothing to pay on that invoice";
    // an earlier attempt that may still succeed is reused or waited for, never duplicated
    const earlier = rows(await db.query(
      "SELECT 1 FROM commercial.payment WHERE invoice_id = $1 AND state IN ('initiated', 'pending', 'unknown')", [r.invoiceId]));
    if (earlier.length > 0) return "a payment for this invoice is already under way";
    const id = rows<{ id: string }>(await db.query(
      `INSERT INTO commercial.payment (tenant_id, invoice_id, provider, amount_minor, currency, state) VALUES ($1, $2, $3, $4, $5, 'initiated')
       RETURNING id`, [r.tenant, r.invoiceId, r.provider, inv.amount, inv.currency]))[0]!.id;
    return { id, ...inv };
  });
  if (typeof open === "string") return open;
  const started = await provider.start({ reference: open.id, amountMinor: BigInt(open.amount), currency: open.currency,
    email: open.email, description: `Invoice ${open.number}`, returnUrl: deps.returnUrl });
  if (started.outcome === "started") {
    await deps.db.query("UPDATE commercial.payment SET state = 'pending', provider_ref = $2, checkout_url = $3 WHERE id = $1",
      [open.id, started.providerRef, started.url]);
    return "";
  }
  // paystack can be asked about our own reference; an unanswered stripe start has no id to ask about
  await deps.db.query("UPDATE commercial.payment SET state = $2, provider_ref = $3 WHERE id = $1",
    [open.id, started.outcome === "refused" ? "failed" : "unknown", r.provider === "paystack" ? open.id : null]);
  return started.outcome === "refused" ? "the provider refused" : "no answer from the provider: it will be checked";
}

export async function processRequests(deps: Deps): Promise<number> {
  const open = rows<Request>(await deps.db.query(
    `SELECT id, tenant_id AS tenant, kind, plan_key AS "planKey", plan_version AS "planVersion", invoice_id AS "invoiceId", provider
     FROM commercial.request WHERE state = 'open' ORDER BY requested_at LIMIT 20`));
  for (const r of open) {
    try {
      const refused = r.kind === "pay" ? await startPayment(deps, r)
        : await deps.transaction((db) => carryOut(db, r, (deps.now ?? (() => new Date()))()));
      await deps.db.query("UPDATE commercial.request SET state = $2, result = $3 WHERE id = $1",
        [r.id, refused ? "refused" : "done", refused || null]);
    } catch (error) {
      deps.log("commercial.request_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      await deps.db.query("UPDATE commercial.request SET state = 'refused', result = 'could not be carried out' WHERE id = $1", [r.id]);
    }
  }
  return open.length;
}

/** Asks the provider about one payment, and records what it says. A different amount or currency confirms nothing. */
export async function check(deps: Deps, paymentId: string): Promise<string> {
  const p = rows<{ id: string; tenant: string; provider: ProviderName; ref: string | null; amount: string; currency: string; state: string }>(
    await deps.db.query(`SELECT id, tenant_id AS tenant, provider, provider_ref AS ref, amount_minor AS amount, currency, state
      FROM commercial.payment WHERE id = $1 AND provider <> 'manual'`, [paymentId]))[0];
  const provider = p && deps.providers.get(p.provider);
  if (!p || !provider || !["pending", "unknown", "failed"].includes(p.state)) return "nothing to check";
  await deps.db.query("UPDATE commercial.payment SET checked_at = now() WHERE id = $1", [p.id]);
  if (!p.ref) {
    await exception(deps.db, p.tenant, "payment_unknown", p.id, "no provider id for this payment: find it in the provider's records");
    return "unknown";
  }
  const status = await provider.status(p.ref);
  if (status.outcome === "paid") {
    if (status.amountMinor !== BigInt(p.amount) || status.currency !== p.currency) {
      await exception(deps.db, p.tenant, "amount_mismatch", p.id, `provider says ${status.amountMinor} ${status.currency}, expected ${p.amount} ${p.currency}`);
      return "mismatch";
    }
    await deps.db.query("UPDATE commercial.payment SET state = 'confirmed' WHERE id = $1", [p.id]);
  } else if (status.outcome === "failed" && p.state !== "failed") {
    await deps.db.query("UPDATE commercial.payment SET state = 'failed' WHERE id = $1", [p.id]);
  }
  return status.outcome;
}

export async function applyEvents(deps: Deps): Promise<number> {
  const waiting = rows<{ provider: ProviderName; eventId: string; paymentId: string; body: Buffer; signature: string; at: Date }>(
    await deps.db.query(`SELECT provider, event_id AS "eventId", payment_id AS "paymentId", body, signature, received_at AS at
      FROM commercial.provider_event WHERE applied_at IS NULL ORDER BY received_at LIMIT 50`));
  let done = 0;
  for (const e of waiting) {
    const secrets = await deps.signingSecrets(e.provider);
    if (secrets.length === 0) continue; // wait for the secret rather than judge without it
    let result = "bad_signature";
    if (verifySignature(e.provider, secrets, e.body, e.signature, Math.floor(e.at.getTime() / 1000))
        && readEvent(e.provider, e.body)?.paymentId === e.paymentId) result = await check(deps, e.paymentId);
    // The provider told us something it does not yet confirm when asked. Nothing else asks again about a payment already
    // marked failed, so the event stays open for a day rather than a late success being lost.
    if ((result === "waiting" || result === "unknown") && (deps.now ?? (() => new Date()))().getTime() - e.at.getTime() < 86_400_000) continue;
    await deps.db.query("UPDATE commercial.provider_event SET applied_at = now(), result = $3 WHERE provider = $1 AND event_id = $2",
      [e.provider, e.eventId, result.slice(0, 60)]);
    done++;
  }
  return done;
}

/** Payments nobody has told us about: asked again, less often as they age, and given up to a person after a week. */
export async function reconcilePayments(deps: Deps): Promise<number> {
  // a process that stopped between recording an attempt and hearing back leaves it as asked, answer unknown
  await deps.db.query(`UPDATE commercial.payment SET state = 'unknown',
      provider_ref = CASE WHEN provider = 'paystack' THEN id::text END
    WHERE state = 'initiated' AND provider <> 'manual' AND created_at < now() - interval '10 minutes'`);
  const due = rows<{ id: string; tenant: string; old: boolean }>(await deps.db.query(
    `SELECT id, tenant_id AS tenant, created_at < now() - interval '7 days' AS old FROM commercial.payment
     WHERE provider <> 'manual' AND state IN ('pending', 'unknown')
       AND coalesce(checked_at, created_at) < now() - greatest(interval '10 minutes', (now() - created_at) / 10) LIMIT 20`));
  for (const p of due) {
    const outcome = await check(deps, p.id);
    if (p.old && outcome !== "paid") await exception(deps.db, p.tenant, "payment_stale", p.id, "not settled after a week");
  }
  return due.length;
}

/** Periods that have ended: overage for the one that closed, the fee for the one that starts, and any pending change. */
export async function rollPeriods(deps: Deps): Promise<number> {
  const now = (deps.now ?? (() => new Date()))();
  const ended = rows<{ id: string }>(await deps.db.query(
    `SELECT id FROM commercial.subscription WHERE state IN ('trialing', 'active', 'past_due', 'suspended') AND period_end <= $1
     ORDER BY period_end LIMIT 50`, [now]));
  for (const { id } of ended) {
    // each on its own: one that cannot be billed must not stop everybody after it
    await deps.transaction(async (db) => {
      const s = rows<{ id: string; tenant: string; account: string; state: string; planKey: string; planVersion: number; anchor: Date;
        from: Date; to: Date; cancel: boolean; nextKey: string | null; nextVersion: number | null; openedKey: string;
        openedVersion: number }>(await db.query(
        `SELECT id, tenant_id AS tenant, account_id AS account, state, plan_key AS "planKey", plan_version AS "planVersion", anchor,
           period_plan_key AS "openedKey", period_plan_version AS "openedVersion",
           period_start AS "from", period_end AS "to", cancel_at_period_end AS cancel, next_plan_key AS "nextKey",
           next_plan_version AS "nextVersion" FROM commercial.subscription WHERE id = $1 AND period_end <= $2 FOR UPDATE`, [id, now]))[0];
      if (!s) return;
      const closed = rows<Plan>(await db.query("SELECT name, currency, billing, amount_minor AS amount FROM commercial.plan WHERE key = $1 AND version = $2",
        [s.openedKey, s.openedVersion]))[0]!;
      const lines: Line[] = [];
      if (s.state !== "trialing") {
        const limits = rows<{ entitlement: string; limit: string | null; mode: "hard" | "soft"; unit: string; price: string; used: string }>(
          await db.query(`SELECT l.entitlement, l.limit_value AS limit, l.mode, l.overage_unit AS unit, l.overage_minor AS price,
              coalesce((SELECT sum(u.quantity) FROM app.usage_event u WHERE u.tenant_id = $3 AND u.meter = l.entitlement
                AND u.occurred_at >= $4 AND u.occurred_at < $5), 0) AS used
            FROM commercial.plan_limit l WHERE l.plan_key = $1 AND l.plan_version = $2 ORDER BY l.entitlement`,
            [s.openedKey, s.openedVersion, s.tenant, s.from, s.to]));
        for (const l of limits) {
          const limit: Limit = { entitlement: l.entitlement, limit: l.limit === null ? null : BigInt(l.limit), mode: l.mode,
            overageUnit: BigInt(l.unit), overageMinor: BigInt(l.price) };
          const line = overage(limit, BigInt(l.used));
          if (line) lines.push(line);
        }
        // per seat and tiered: billed for the period that closed, on the most there were at once or on what was used
        const prices = rows<{ entitlement: string; model: "graduated" | "volume"; tiers: Tier[]; quantity: string }>(await db.query(
          `SELECT entitlement, model, tiers, commercial.billable_quantity($3, entitlement, $4, $5) AS quantity
           FROM commercial.plan_price WHERE plan_key = $1 AND plan_version = $2 ORDER BY entitlement`,
          [s.openedKey, s.openedVersion, s.tenant, s.from, s.to]));
        for (const p of prices) lines.push(...tiered(p.entitlement, p.model, p.tiers, BigInt(p.quantity)));
      }
      if (s.cancel || s.state === "suspended") {
        await db.query("UPDATE commercial.subscription SET state = $2, reason = $3 WHERE id = $1",
          [s.id, s.cancel ? "cancelled" : "expired", s.cancel ? "cancelled at period end" : "unpaid at period end"]);
        if (lines.length > 0) await draft(db, s, "final", closed.currency, s.from, s.to, lines);
        return;
      }
      const key = s.nextKey ?? s.planKey, version = s.nextVersion ?? s.planVersion;
      const next = rows<Plan>(await db.query("SELECT name, currency, billing, amount_minor AS amount FROM commercial.plan WHERE key = $1 AND version = $2",
        [key, version]))[0]!;
      const anchor = s.state === "trialing" ? s.to : s.anchor;
      const end = rows<{ at: Date }>(await db.query("SELECT commercial.boundary_after($1, $2, $3) AS at", [anchor, next.billing, s.to]))[0]!.at;
      await db.query(`UPDATE commercial.subscription SET period_start = $2, period_end = $3, anchor = $4, plan_key = $5, plan_version = $6,
        next_plan_key = NULL, next_plan_version = NULL, reason = 'new period' WHERE id = $1`, [s.id, s.to, end, anchor, key, version]);
      // a trial that ends owes its first fee; it is past due until paid
      if (s.state === "trialing") await db.query("UPDATE commercial.subscription SET state = 'past_due', reason = 'trial ended' WHERE id = $1", [s.id]);
      lines.unshift(planLine(next.name, `${key}:${version}`, BigInt(next.amount), s.to, end));
      await draft(db, s, "renewal", next.currency, s.to, end, lines);
    }).catch((error: unknown) => {
      deps.log("commercial.roll_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
    });
  }
  return ended.length;
}

/** Late payment: suspended the day the invoice becomes overdue, that is the day after its due date. No grace period. */
export async function ageDebts(deps: Deps): Promise<number> {
  const late = await deps.db.query(`UPDATE commercial.subscription s SET state = 'past_due', reason = 'an invoice is overdue'
    WHERE s.state = 'active' AND EXISTS (SELECT 1 FROM commercial.invoice i WHERE i.subscription_id = s.id AND i.state = 'open' AND i.due_on < current_date)
    RETURNING 1`);
  const stopped = await deps.db.query(`UPDATE commercial.subscription s SET state = 'suspended', reason = 'an invoice is overdue'
    WHERE s.state IN ('past_due', 'pending_payment')
      AND EXISTS (SELECT 1 FROM commercial.invoice i WHERE i.subscription_id = s.id AND i.state = 'open' AND i.due_on < current_date)
    RETURNING 1`);
  // An overdue invoice that was voided is no longer owed. Only for a subscription that has paid before: one that never
  // paid must not become active because its first invoice was cancelled.
  await deps.db.query(`UPDATE commercial.subscription s SET state = 'active', reason = 'nothing is overdue any more'
    WHERE s.state IN ('past_due', 'suspended') AND s.reason = 'an invoice is overdue'
      AND EXISTS (SELECT 1 FROM commercial.invoice i WHERE i.subscription_id = s.id AND i.state = 'void' AND i.due_on < current_date)
      AND EXISTS (SELECT 1 FROM commercial.invoice i WHERE i.subscription_id = s.id AND i.state = 'paid')
      AND NOT EXISTS (SELECT 1 FROM commercial.invoice i WHERE i.subscription_id = s.id AND i.state = 'open' AND i.due_on < current_date)`);
  return rows(late).length + rows(stopped).length;
}

/** Warnings before something happens, once each: an invoice coming due, and a trial about to end. */
export async function remind(deps: Deps): Promise<void> {
  await deps.db.query(`INSERT INTO commercial.notice (tenant_id, key, title, body)
    SELECT tenant_id, CASE WHEN due_on = current_date THEN 'due_today:' ELSE 'due_soon:' END || id,
      'Invoice ' || number || CASE WHEN due_on = current_date THEN ' is due today' ELSE ' is due soon' END,
      'Invoice ' || number || ' is due on ' || due_on || '. If it is unpaid your subscription is suspended the next day.'
    FROM commercial.invoice WHERE state = 'open' AND due_on BETWEEN current_date AND current_date + 3
    ON CONFLICT DO NOTHING`);
  await deps.db.query(`INSERT INTO commercial.notice (tenant_id, key, title, body)
    SELECT tenant_id, 'trial_ending:' || id, 'Your trial ends soon', 'Your trial ends on ' || (period_end AT TIME ZONE 'UTC')::date
      || '. Your first invoice follows.'
    FROM commercial.subscription WHERE state = 'trialing' AND period_end <= now() + interval '3 days' ON CONFLICT DO NOTHING`);
}

/** Disagreements between records. Nothing is repaired here: a person decides. */
export async function detect(deps: Deps): Promise<void> {
  const found = rows<{ tenant: string; kind: string; subject: string; detail: string }>(await deps.db.query(
    `SELECT tenant_id AS tenant, 'invoice_total' AS kind, id::text AS subject, 'total differs from its lines' AS detail FROM commercial.invoice i
       WHERE state <> 'void' AND total_minor <> coalesce((SELECT sum(amount_minor) FROM commercial.invoice_line l WHERE l.invoice_id = i.id), 0)
     UNION ALL SELECT tenant_id, 'overpaid', id::text, 'confirmed payments and credits exceed the total' FROM commercial.invoice i
       WHERE total_minor < coalesce((SELECT sum(amount_minor) FROM commercial.payment p WHERE p.invoice_id = i.id AND p.state = 'confirmed'), 0)
         + coalesce((SELECT sum(amount_minor) FROM commercial.credit_note c WHERE c.invoice_id = i.id AND c.approved_by IS NOT NULL), 0)
     UNION ALL SELECT tenant_id, 'paid_after_void', id::text, 'money confirmed against a void invoice' FROM commercial.payment p
       WHERE state = 'confirmed' AND EXISTS (SELECT 1 FROM commercial.invoice i WHERE i.id = p.invoice_id AND i.state = 'void')
     UNION ALL SELECT c.tenant_id, 'counter_drift', c.entitlement || ':' || c.tenant_id || ':' || c.period_start::date,
         'period counter differs from usage events and open reservations' FROM app.usage_counter c
       WHERE c.period_start > now() - interval '40 days' AND c.used <>
         coalesce((SELECT sum(u.quantity) FROM app.usage_event u WHERE u.tenant_id = c.tenant_id AND u.meter = c.entitlement
           AND u.occurred_at >= c.period_start AND u.occurred_at < coalesce((SELECT min(n.period_start) FROM app.usage_counter n
             WHERE n.tenant_id = c.tenant_id AND n.entitlement = c.entitlement AND n.period_start > c.period_start), 'infinity')), 0)
         + (SELECT count(*) FROM app.usage_reservation r WHERE r.tenant_id = c.tenant_id AND r.entitlement = c.entitlement
           AND r.period_start = c.period_start AND r.state = 'reserved')
     UNION ALL SELECT tenant_id, 'tax_rate_missing', id::text, 'draft cannot be finalised: no approved tax rate for the customer''s country'
       FROM commercial.invoice WHERE state = 'draft' AND NOT commercial.tax_ready(id)
     LIMIT 100`));
  for (const f of found) await exception(deps.db, f.tenant, f.kind, f.subject, f.detail);
}
