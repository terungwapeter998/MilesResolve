// What a workspace sees and may ask for. Row security decides which rows; app.require gives the clearer refusal.
interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;

export async function overview(tx: Tx) {
  await tx.query("SELECT app.require($1)", ["commercial.read"]);
  const list = async (sql: string) => rows<Record<string, unknown>>(await tx.query(sql));
  return {
    subscription: (await list(`SELECT s.state, s.plan_key AS "planKey", s.plan_version AS "planVersion", p.name, p.currency, p.billing,
        p.amount_minor AS "amountMinor", s.period_start AS "periodStart", s.period_end AS "periodEnd",
        s.cancel_at_period_end AS "cancelAtPeriodEnd", s.next_plan_key AS "nextPlanKey"
      FROM commercial.subscription s JOIN commercial.plan p ON p.key = s.plan_key AND p.version = s.plan_version
      ORDER BY s.state IN ('cancelled', 'expired'), s.period_start DESC LIMIT 1`))[0] ?? null,
    entitlements: await list(`SELECT entitlement, unit, counted, limit_value AS "limit", used, mode, source, reason,
      period_start AS "periodStart", evaluated_at AS "evaluatedAt" FROM app.entitlements()`),
    plans: await list(`SELECT key, version, name, currency, billing, amount_minor AS "amountMinor", trial_days AS "trialDays",
        coalesce((SELECT jsonb_agg(jsonb_build_object('entitlement', x.entitlement, 'model', x.model, 'tiers', x.tiers) ORDER BY x.entitlement)
          FROM commercial.plan_price x WHERE x.plan_key = p.key AND x.plan_version = p.version), '[]') AS prices
      FROM commercial.plan p WHERE state = 'published'
        AND version = (SELECT max(version) FROM commercial.plan q WHERE q.key = p.key AND q.state = 'published') ORDER BY amount_minor`),
    invoices: await list(`SELECT id, number, state, currency, total_minor AS "totalMinor", due_on AS "dueOn",
      period_start AS "periodStart", period_end AS "periodEnd" FROM commercial.invoice WHERE state <> 'draft' ORDER BY created_at DESC LIMIT 36`),
    drafts: Number((await list("SELECT count(*) AS n FROM commercial.invoice WHERE state = 'draft'"))[0]!.n),
    payments: await list(`SELECT invoice_id AS "invoiceId", provider, state, amount_minor AS "amountMinor", currency,
      CASE WHEN state = 'pending' THEN checkout_url END AS "checkoutUrl", created_at AS "createdAt"
      FROM commercial.payment ORDER BY created_at DESC LIMIT 20`),
    notices: await list(`SELECT title, body, created_at AS "at" FROM commercial.notice ORDER BY created_at DESC LIMIT 20`),
    requests: await list(`SELECT kind, state, result, requested_at AS "requestedAt" FROM commercial.request ORDER BY requested_at DESC LIMIT 10`),
  };
}

export async function invoiceLines(tx: Tx, invoiceId: string) {
  await tx.query("SELECT app.require($1)", ["commercial.read"]);
  return rows(await tx.query(`SELECT kind, description, quantity, unit_minor AS "unitMinor", amount_minor AS "amountMinor", provenance
    FROM commercial.invoice_line WHERE invoice_id = $1 ORDER BY line`, [invoiceId]));
}

/** A finalised invoice as rows of cells, for a downloaded file. Amounts are written with the currency's decimals. */
export async function invoiceTable(tx: Tx, invoiceId: string): Promise<{ number: string; table: (string | number)[][] } | null> {
  const h = rows<{ number: string; state: string; currency: string; total: string; issued: Date; due: Date | null; from: Date; to: Date;
    name: string; country: string; email: string; paid: string; credited: string }>(await tx.query(
    `SELECT number, state, currency, total_minor AS total, issued_at AS issued, due_on AS due, period_start AS "from",
      period_end AS "to", legal_name AS name, country, billing_email AS email, paid_minor AS paid, credited_minor AS credited
     FROM app.invoice_header($1)`, [invoiceId]))[0];
  if (!h) return null;
  const t = rows<{ tax: string; status: string; name: string | null; ppm: number | null; customer: string | null;
    seller: string | null; address: string | null; sellerId: string | null }>(await tx.query(
    `SELECT tax_minor AS tax, tax_status AS status, tax_name AS name, tax_ppm AS ppm, customer_tax_id AS customer,
      seller_name AS seller, seller_address AS address, seller_tax_id AS "sellerId" FROM app.invoice_tax($1)`, [invoiceId]))[0]!;
  const said = t.status === "reverse_charge" ? "Reverse charge: the customer accounts for the tax."
    : t.status === "exempt" ? "Exempt from tax." : t.status === "taxed" ? `${t.name}, ${(t.ppm ?? 0) / 10_000}%` : "Nothing due.";
  const digits = new Intl.NumberFormat("en", { style: "currency", currency: h.currency }).resolvedOptions().maximumFractionDigits ?? 2;
  const money = (minor: string | bigint) => {
    const text = String(minor).padStart(digits + 1, "0");
    return digits ? `${text.slice(0, -digits)}.${text.slice(-digits)}` : text;
  };
  const day = (d: Date | null) => d ? new Date(d).toISOString().slice(0, 10) : "";
  const lines = await invoiceLines(tx, invoiceId) as { description: string; quantity: string; unitMinor: string; amountMinor: string }[];
  const owed = BigInt(h.total) - BigInt(h.paid) - BigInt(h.credited);
  return { number: h.number, table: [
    ["Invoice", h.number, h.state, ""], ["From", t.seller ?? "", t.address ?? "", t.sellerId ?? ""],
    ["Billed to", h.name, h.country, h.email], ["Customer tax number", t.customer ?? "", "", ""],
    ["Issued", day(h.issued), "Due", day(h.due)], ["Period", day(h.from), "to", day(h.to)], ["", "", "", ""],
    ["Description", "Quantity", `Unit price ${h.currency}`, `Amount ${h.currency}`],
    ...lines.map((l) => [l.description, String(l.quantity), money(l.unitMinor), money(l.amountMinor)]),
    ["", "", "Before tax", money(BigInt(h.total) - BigInt(t.tax))], ["", "", "Tax", money(t.tax)], ["", "", "Total", money(h.total)], ["", "", "Paid", money(h.paid)], ["", "", "Credited", money(h.credited)],
    ["", "", "Owed", money(owed > 0n && h.state !== "void" ? owed : 0n)], [said, "", "", ""],
  ] };
}

export interface Ask { kind: "subscribe" | "change_plan" | "cancel" | "resume" | "pay"; planKey?: string | null; planVersion?: number | null;
  invoiceId?: string | null; provider?: "paystack" | "stripe" | null }

/** Prices, amounts and states are never taken from the caller: only which plan or which invoice. */
export async function ask(tx: Tx, a: Ask) {
  await tx.query("SELECT app.require($1)", ["commercial.manage"]);
  await tx.query(`INSERT INTO commercial.request (tenant_id, kind, plan_key, plan_version, invoice_id, provider, requested_by)
    VALUES (app.current_tenant(), $1, $2, $3, $4, $5, app.current_principal())`,
    [a.kind, a.planKey ?? null, a.planVersion ?? null, a.invoiceId ?? null, a.provider ?? null]);
}

export async function commercialStats(maintenance: Tx) {
  return rows<{ metric: string; n: number }>(await maintenance.query(
    `SELECT 'exceptions_open' AS metric, count(*)::float8 AS n FROM commercial.billing_exception WHERE state = 'open'
     UNION ALL SELECT 'payments_unknown', count(*)::float8 FROM commercial.payment WHERE state = 'unknown'
     UNION ALL SELECT 'events_waiting', count(*)::float8 FROM commercial.provider_event WHERE applied_at IS NULL
     UNION ALL SELECT 'drafts_waiting', count(*)::float8 FROM commercial.invoice WHERE state = 'draft' AND created_at < now() - interval '2 days'
     UNION ALL SELECT 'unpublished', count(*)::float8 FROM commercial.outbox WHERE published_at IS NULL AND created_at < now() - interval '10 minutes'
     UNION ALL SELECT 'notices_failed', count(*)::float8 FROM commercial.notice WHERE state = 'failed' AND created_at > now() - interval '7 days'
     UNION ALL SELECT 'requests_waiting', count(*)::float8 FROM commercial.request WHERE state = 'open' AND requested_at < now() - interval '10 minutes'`));
}
