// Answers questions about the facts. A request names a metric and one of its dimensions; it never carries SQL.
import { csvCell, metricOf, METRICS, wilson, type Kind, type Metric } from "../domain/metrics.ts";
import { KEPT_DAYS } from "./projection.ts";

interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;
export class AnalyticsError extends Error { readonly code = "22023"; }

export const BUCKETS = ["none", "day", "week", "month"] as const;
export interface Request { metric: string; from: Date; to: Date; bucket: (typeof BUCKETS)[number]; by: string | null; timezone: string }
export interface Point {
  bucket: Date | null; group: string | null;
  value: number | null; // null: there was nothing to measure, which is not zero
  numerator: number | null; denominator: number | null; interval: [number, number] | null;
}
export interface Freshness { kind: Kind; status: "never" | "fresh" | "stale" | "failed" | "discrepancy"; asOf: Date | null; quality: Record<string, number> }
const MAX_POINTS = 1000, STALE_MINUTES = 60;

function check(r: Request): Metric {
  const metric = metricOf(r.metric);
  if (!metric) throw new AnalyticsError("analytics: unknown metric");
  const span = (r.to.getTime() - r.from.getTime()) / 86_400_000;
  if (!(span > 0 && span <= KEPT_DAYS)) throw new AnalyticsError(`analytics: the window is more than 0 and at most ${KEPT_DAYS} days`);
  if (r.by !== null && !(metric.dims as readonly string[]).includes(r.by)) throw new AnalyticsError("analytics: this metric cannot be split that way");
  if (!BUCKETS.includes(r.bucket)) throw new AnalyticsError("analytics: unknown bucket");
  try { new Intl.DateTimeFormat("en", { timeZone: r.timezone }); } catch { throw new AnalyticsError("analytics: unknown time zone"); }
  return metric;
}

const kindsOf = (m: Metric): Kind[] => m.type === "per" ? [...kindsOf(metricOf(m.over)!), ...kindsOf(metricOf(m.under)!)] : [m.kind];

export async function freshness(tx: Tx, kinds: Kind[]): Promise<Freshness[]> {
  const found = rows<{ kind: Kind; status: string; asOf: Date | null; quality: Record<string, number> }>(await tx.query(
    `SELECT kind, status, projected_at AS "asOf", quality FROM app.analytics_source_state WHERE kind = ANY ($1::text[])`, [kinds]));
  return [...new Set(kinds)].map((kind) => {
    const s = found.find((f) => f.kind === kind);
    if (!s) return { kind, status: "never" as const, asOf: null, quality: {} };
    const old = !s.asOf || Date.now() - s.asOf.getTime() > STALE_MINUTES * 60_000;
    return { kind, asOf: s.asOf, quality: s.quality,
      status: s.status === "failed" ? "failed" as const : s.status === "discrepancy" ? "discrepancy" as const : old ? "stale" as const : "fresh" as const };
  });
}

async function points(tx: Tx, metric: Exclude<Metric, { type: "per" }>, r: Request): Promise<Point[]> {
  const params: unknown[] = [metric.kind, r.from, r.to];
  const add = (v: unknown) => `$${params.push(v)}`;
  const bucket = r.bucket === "none" ? "NULL::timestamptz" : `date_trunc(${add(r.bucket)}, occurred_at, ${add(r.timezone)})`;
  const group = r.by === null ? "NULL::text" : `coalesce(dims ->> ${add(r.by)}, '(none)')`;
  const den = metric.type === "ratio" ? metric.denominator : metric.where;
  const num = metric.type === "ratio" ? `(${metric.numerator}) AND (${den})` : den;
  const of = metric.type === "median" ? `percentile_cont(0.5) WITHIN GROUP (ORDER BY ${metric.column}) FILTER (WHERE ${den})`
    : metric.type === "sum" ? `sum(${metric.column}) FILTER (WHERE ${den})`
    : metric.type === "share" ? `sum(quantity) FILTER (WHERE ${den}) / nullif(sum(quantity_of) FILTER (WHERE ${den}), 0)` : "NULL";
  const found = rows<{ bucket: Date | null; grp: string | null; num: string; den: string; of: string | null }>(await tx.query(
    `SELECT ${bucket} AS bucket, ${group} AS grp, count(*) FILTER (WHERE ${num}) AS num, count(*) FILTER (WHERE ${den}) AS den, ${of} AS of
     FROM app.analytics_fact WHERE kind = $1 AND occurred_at >= $2 AND occurred_at < $3
     GROUP BY 1, 2 ORDER BY 1, 2 LIMIT ${MAX_POINTS + 1}`, params));
  if (found.length > MAX_POINTS) throw new AnalyticsError("analytics: too many results; narrow the window or the split");
  return found.map((f) => {
    const numerator = Number(f.num), denominator = Number(f.den);
    const value = metric.type === "count" ? numerator
      : metric.type === "ratio" ? (denominator === 0 ? null : Math.round((numerator / denominator) * 1000) / 10)
      : f.of === null ? null
      : Math.round(Number(f.of) * (metric.type === "share" ? (metric.unit === "percent" ? 100 : 1) : metric.scale) * 100) / 100;
    return { bucket: f.bucket, group: f.grp, value, denominator,
      numerator: metric.type === "ratio" ? numerator : null,
      interval: metric.type === "ratio" ? wilson(numerator, denominator) : null };
  });
}

export async function run(tx: Tx, r: Request) {
  await tx.query("SELECT app.require('analytics.read')");
  await tx.query("SET LOCAL statement_timeout = '10s'");
  return compute(tx, r);
}

/** The same answer without asking who: only for the scheduler, which has checked the report owner's permission itself. */
export async function compute(tx: Tx, r: Request) {
  const metric = check(r);
  const sources = await freshness(tx, kindsOf(metric));
  const meta = { id: metric.id, version: metric.version, name: metric.name, unit: metric.unit, definition: metric.definition,
    limitations: metric.limitations };
  // a source never read has no zero in it: say so and give nothing
  if (sources.some((s) => s.status === "never")) return { metric: meta, sources, points: [] as Point[], unavailable: true };
  if (metric.type !== "per") return { metric: meta, sources, points: await points(tx, metric, r), unavailable: false };
  const over = await points(tx, metricOf(metric.over) as Exclude<Metric, { type: "per" }>, r);
  const under = await points(tx, metricOf(metric.under) as Exclude<Metric, { type: "per" }>, r);
  const key = (p: Point) => String(p.bucket?.getTime() ?? 0);
  const below = new Map(under.map((p) => [key(p), p.value]));
  return { metric: meta, sources, unavailable: false, points: over.map((p): Point => {
    const d = below.get(key(p)) ?? 0;
    return { bucket: p.bucket, group: null, numerator: p.value, denominator: d, interval: null,
      value: p.value === null || !d ? null : Math.round(p.value / d) };
  }) };
}

/** The records behind a figure: identifiers only. Opening one still needs that record's own permission. */
export async function contributing(tx: Tx, r: Request) {
  await tx.query("SELECT app.require('analytics.read')");
  const metric = check(r);
  if (metric.type === "per") throw new AnalyticsError("analytics: ask about one of the two totals");
  const where = metric.type === "ratio" ? metric.denominator : metric.where;
  return rows<{ sourceId: string; occurredAt: Date; state: string; outcome: string | null; transform: number }>(await tx.query(
    `SELECT source_id AS "sourceId", occurred_at AS "occurredAt", state, outcome, transform_version AS transform
     FROM app.analytics_fact WHERE kind = $1 AND occurred_at >= $2 AND occurred_at < $3 AND (${where})
     ORDER BY occurred_at DESC LIMIT 100`, [metric.kind, r.from, r.to]));
}

export async function exportCsv(tx: Tx, r: Request) {
  await tx.query("SELECT app.require('analytics.export')");
  const result = await run(tx, r);
  if (result.unavailable) throw new AnalyticsError("analytics: there is nothing measured to export yet");
  const head = ["metric", "version", "unit", "from", "to", "timezone", "bucket", "group", "value", "numerator", "denominator", "data_status"];
  const status = result.sources.map((s) => `${s.kind}:${s.status}`).join(" ");
  const lines = result.points.map((p) => [result.metric.id, result.metric.version, result.metric.unit, r.from.toISOString(), r.to.toISOString(),
    r.timezone, p.bucket?.toISOString() ?? "", p.group ?? "", p.value, p.numerator, p.denominator, status].map(csvCell).join(","));
  await tx.query("INSERT INTO app.analytics_export (tenant_id, metric, version, request, rows) VALUES (app.current_tenant(), $1, $2, $3, $4)",
    [result.metric.id, result.metric.version, JSON.stringify(r), lines.length]);
  return { filename: `${result.metric.id}-v${result.metric.version}.csv`, csv: [head.join(","), ...lines].join("\r\n") };
}

export async function catalogue(tx: Tx) {
  await tx.query("SELECT app.require('analytics.read')");
  const setting = rows<{ enabled: boolean }>(await tx.query("SELECT enabled FROM app.analytics_setting"))[0];
  const kinds = METRICS.flatMap(kindsOf);
  return { enabled: setting?.enabled ?? false, sources: await freshness(tx, kinds),
    metrics: METRICS.map((m) => ({ id: m.id, version: m.version, name: m.name, unit: m.unit, definition: m.definition,
      limitations: m.limitations, dims: m.dims })) };
}

export async function setEnabled(tx: Tx, enabled: boolean) {
  await tx.query("SELECT app.require('analytics.manage')");
  await tx.query(
    `INSERT INTO app.analytics_setting (tenant_id, enabled, changed_by) VALUES (app.current_tenant(), $1, app.current_principal())
     ON CONFLICT (tenant_id) DO UPDATE SET enabled = excluded.enabled`, [enabled]);
}

export interface Cost { category: string; provider: string; currency: string; amountMinor: number; periodStart: string; periodEnd: string;
  method: string; evidence: string }
export async function recordCost(tx: Tx, c: Cost) {
  await tx.query("SELECT app.require('analytics.manage')");
  if (!Number.isSafeInteger(c.amountMinor) || c.amountMinor < 0) throw new AnalyticsError("analytics: the amount is a whole number of minor units");
  await tx.query(
    `INSERT INTO app.analytics_cost (tenant_id, category, provider, currency, amount_minor, period_start, period_end, method, evidence, entered_by)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, app.current_principal())`,
    [c.category, c.provider, c.currency, c.amountMinor, c.periodStart, c.periodEnd, c.method, c.evidence]);
}
export async function voidCost(tx: Tx, id: string) {
  await tx.query("SELECT app.require('analytics.manage')");
  await tx.query("UPDATE app.analytics_cost SET voided_at = now() WHERE id = $1", [id]);
}
/** Totals are per currency and per way of knowing: an estimate is never added to an invoice, nor one currency to another. */
export async function costs(tx: Tx) {
  await tx.query("SELECT app.require('analytics.read')");
  const entries = rows(await tx.query(
    `SELECT id, category, provider, currency, amount_minor::text AS "amountMinor", period_start::text AS "periodStart",
       period_end::text AS "periodEnd", method, evidence, entered_by AS "enteredBy", voided_at AS "voidedAt"
     FROM app.analytics_cost ORDER BY period_end DESC, entered_at DESC LIMIT 200`));
  const totals = rows(await tx.query(
    `SELECT currency, method, category, sum(amount_minor)::text AS "amountMinor" FROM app.analytics_cost
     WHERE voided_at IS NULL GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`));
  return { entries, totals };
}
