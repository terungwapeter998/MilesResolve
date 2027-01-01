// Experiments, before-and-after comparisons with a comparison group, forecasts, and estimates of effort avoided.
import { metricOf, type Metric } from "../domain/metrics.ts";
import { forecast, MIN_DAYS } from "../domain/forecast.ts";
import { compareProportions, differenceInDifferences, holm, sampleSize, splitIsBroken, type Cell } from "../domain/statistics.ts";
import { AnalyticsError } from "./query.ts";

interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;
const DAY = 86_400_000;
const requireRead = (tx: Tx) => tx.query("SELECT app.require('analytics.read')");

type CaseRatio = Extract<Metric, { type: "ratio" }>;
function caseRatio(id: string): CaseRatio {
  const m = metricOf(id);
  if (!m || m.type !== "ratio" || m.kind !== "case") throw new AnalyticsError("analytics: choose a rate measured on cases");
  return m;
}

// ---- experiments --------------------------------------------------------------------------------------------------------
export interface Experiment { name: string; hypothesis: string; primaryMetric: string; guardrails: string[]; category: string | null;
  channel: string | null; controlText: string; treatmentText: string; baselinePercent: number; minEffectPoints: number }

export async function registerExperiment(tx: Tx, e: Experiment) {
  await tx.query("SELECT app.require('analytics.manage')");
  caseRatio(e.primaryMetric);
  e.guardrails.forEach(caseRatio);
  if (!(e.baselinePercent > 0 && e.baselinePercent < 100 && e.minEffectPoints > 0)) throw new AnalyticsError("analytics: give a baseline and an effect");
  await tx.query(
    `INSERT INTO app.analytics_experiment (tenant_id, name, hypothesis, primary_metric, guardrails, category, channel, control_text,
       treatment_text, baseline_percent, min_effect_points, sample_per_arm, created_by)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, app.current_principal())`,
    [e.name, e.hypothesis, e.primaryMetric, e.guardrails, e.category, e.channel, e.controlText, e.treatmentText, e.baselinePercent,
      e.minEffectPoints, sampleSize(e.baselinePercent, e.minEffectPoints)]);
}
export async function moveExperiment(tx: Tx, id: string, state: "approved" | "running" | "stopped", reason: string | null) {
  await tx.query("SELECT app.require('analytics.manage')");
  await tx.query("UPDATE app.analytics_experiment SET state = $2, stop_reason = $3 WHERE id = $1", [id, state, reason]);
}

export async function experimentWorkspaces(maintenance: Tx) {
  return rows<{ tenant: string }>(await maintenance.query(
    "SELECT tenant_id AS tenant FROM app.analytics_experiment WHERE state = 'running'"));
}
/** For the worker. The arm follows from the experiment and the customer (the case where unknown), so it cannot be chosen. */
export async function assignArms(tx: Tx): Promise<number> {
  const done = await tx.query(
    `INSERT INTO app.analytics_assignment (tenant_id, experiment_id, case_id, arm)
     SELECT c.tenant_id, e.id, c.id,
       CASE WHEN get_byte(sha256(convert_to(e.id::text || ':' || coalesce(c.customer_id, c.id)::text, 'UTF8')), 0) % 2 = 0
            THEN 'control' ELSE 'treatment' END
     FROM app.analytics_experiment e
     JOIN app.support_case c ON c.tenant_id = e.tenant_id AND c.created_at >= e.started_at
     LEFT JOIN app.support_category g ON g.tenant_id = c.tenant_id AND g.id = c.category_id
     LEFT JOIN app.inbound_connection n ON n.tenant_id = c.tenant_id AND n.id = c.connection_id
     WHERE e.state = 'running' AND (e.category IS NULL OR g.code = e.category) AND (e.channel IS NULL OR n.channel = e.channel)
     ON CONFLICT DO NOTHING`);
  return (done as { rowCount?: number }).rowCount ?? 0;
}

/** Which cases are in which arm, for those who work them. */
export async function arms(tx: Tx) {
  await tx.query("SELECT app.require('support.work')");
  return rows(await tx.query(
    `SELECT c.reference, a.arm, CASE a.arm WHEN 'control' THEN e.control_text ELSE e.treatment_text END AS instruction, e.name
     FROM app.analytics_assignment a
     JOIN app.analytics_experiment e ON e.tenant_id = a.tenant_id AND e.id = a.experiment_id AND e.state = 'running'
     JOIN app.support_case c ON c.tenant_id = a.tenant_id AND c.id = a.case_id
     WHERE c.state NOT IN ('resolved', 'closed', 'cancelled') ORDER BY a.at DESC LIMIT 100`));
}

async function armCounts(tx: Tx, experimentId: string, metric: CaseRatio) {
  const found = rows<{ arm: string; assigned: number; hits: number; of: number }>(await tx.query(
    `SELECT a.arm, count(*)::int AS assigned,
       count(*) FILTER (WHERE (${metric.numerator}) AND (${metric.denominator}))::int AS hits,
       count(*) FILTER (WHERE ${metric.denominator})::int AS of
     FROM app.analytics_assignment a
     LEFT JOIN app.analytics_fact f ON f.tenant_id = a.tenant_id AND f.kind = 'case' AND f.source_id = a.case_id::text
     WHERE a.experiment_id = $1 GROUP BY a.arm`, [experimentId]));
  const of = (arm: string) => found.find((x) => x.arm === arm) ?? { arm, assigned: 0, hits: 0, of: 0 };
  return { control: of("control"), treatment: of("treatment") };
}

/** No result is shown while it runs below its planned size: looking early and stopping on a good day proves nothing. */
export async function experiments(tx: Tx) {
  await requireRead(tx);
  const found = rows<{ id: string; primaryMetric: string; guardrails: string[]; state: string; samplePerArm: number; startedAt: Date | null } & Record<string, unknown>>(
    await tx.query(`SELECT id, name, hypothesis, primary_metric AS "primaryMetric", guardrails, category, channel,
      control_text AS "controlText", treatment_text AS "treatmentText", sample_per_arm AS "samplePerArm", state,
      created_by AS "createdBy", approved_by AS "approvedBy", started_at AS "startedAt", stopped_at AS "stoppedAt",
      stop_reason AS "stopReason" FROM app.analytics_experiment ORDER BY created_at DESC LIMIT 50`));
  const out = [];
  for (const e of found) {
    if (!e.startedAt) { out.push({ ...e, result: null }); continue; }
    const primary = await armCounts(tx, e.id, caseRatio(e.primaryMetric));
    const reached = Math.min(primary.control.of, primary.treatment.of) >= e.samplePerArm;
    const progress = { control: primary.control.assigned, treatment: primary.treatment.assigned,
      settled: Math.min(primary.control.of, primary.treatment.of) };
    if (e.state !== "stopped" && !reached) { out.push({ ...e, result: { progress, notYet: true } }); continue; }
    const measures = [];
    for (const id of [e.primaryMetric, ...e.guardrails]) {
      const counts = id === e.primaryMetric ? primary : await armCounts(tx, e.id, caseRatio(id));
      measures.push({ metric: id, control: counts.control, treatment: counts.treatment,
        difference: compareProportions(counts.control, counts.treatment) });
    }
    const adjusted = holm(measures.map((m) => m.difference?.p ?? 1));
    const warnings = [
      ...(splitIsBroken(primary.control.assigned, primary.treatment.assigned) ? ["The arms are too uneven to be chance: do not trust this result."] : []),
      ...(reached ? [] : ["Stopped before the planned size: treat this as inconclusive."]),
    ];
    out.push({ ...e, result: { progress, notYet: false, warnings, measures: measures.map((m, i) => ({ ...m, adjustedP: adjusted[i] })) } });
  }
  return out;
}

// ---- difference in differences ------------------------------------------------------------------------------------------
export interface Comparison { metric: string; by: string; treated: string; other: string; changedAt: Date; days: number }

/** Did the treated group move more than the comparison group after the change? With a check on the weeks before. */
export async function compareGroups(tx: Tx, c: Comparison) {
  await requireRead(tx);
  const metric = caseRatio(c.metric);
  if (!(metric.dims as readonly string[]).includes(c.by) || c.treated === c.other) throw new AnalyticsError("analytics: choose two different groups");
  if (!(c.days >= 7 && c.days <= 120) || c.changedAt.getTime() + c.days * DAY > Date.now()) {
    throw new AnalyticsError("analytics: 7 to 120 days, all of them after the change already past");
  }
  const cell = async (group: string, from: number): Promise<Cell> => rows<Cell>(await tx.query(
    `SELECT count(*) FILTER (WHERE (${metric.numerator}) AND (${metric.denominator}))::int AS hits,
       count(*) FILTER (WHERE ${metric.denominator})::int AS of
     FROM app.analytics_fact WHERE kind = 'case' AND occurred_at >= $1 AND occurred_at < $2 AND dims ->> $3 = $4`,
    [new Date(from), new Date(from + c.days * DAY), c.by, group]))[0]!;
  const t = c.changedAt.getTime();
  const estimate = async (at: number) => {
    const cells = [await cell(c.treated, at - c.days * DAY), await cell(c.treated, at), await cell(c.other, at - c.days * DAY), await cell(c.other, at)] as const;
    return { cells, effect: differenceInDifferences(...cells) };
  };
  const real = await estimate(t);
  const placebo = await estimate(t - c.days * DAY); // a change that did not happen: it should show nothing
  const excludesZero = (e: { interval: [number, number] } | null) => e !== null && (e.interval[0] > 0 || e.interval[1] < 0);
  return { metric: metric.id, version: metric.version, cells: real.cells, effect: real.effect, placebo: placebo.effect,
    verdict: real.effect === null ? "Too few cases in some period to estimate."
      : excludesZero(placebo.effect) ? "The groups were already moving apart before the change: this estimate cannot be relied on."
      : placebo.effect === null ? "There is not enough earlier data to check the groups moved together before."
      : excludesZero(real.effect) ? "The treated group moved differently after the change."
      : "No difference distinguishable from chance.",
    caution: "An estimate from observed data. It holds only if nothing else changed for one group at the same time." };
}

// ---- forecasts ----------------------------------------------------------------------------------------------------------
async function daily(tx: Tx, metricId: string, from: number, to: number): Promise<number[]> {
  const m = metricOf(metricId);
  if (!m || m.type !== "count") throw new AnalyticsError("analytics: only counts are forecast");
  const found = rows<{ d: number; n: number }>(await tx.query(
    `SELECT floor(extract(epoch FROM occurred_at) / 86400)::int AS d, count(*)::int AS n FROM app.analytics_fact
     WHERE kind = $1 AND occurred_at >= $2 AND occurred_at < $3 AND (${m.where}) GROUP BY 1`, [m.kind, new Date(from), new Date(to)]));
  const by = new Map(found.map((f) => [f.d, f.n]));
  return Array.from({ length: Math.round((to - from) / DAY) }, (_, i) => by.get(from / DAY + i) ?? 0);
}

/** From complete UTC days only, starting at the first day anything was recorded: earlier empty days are not real zeros. */
export async function makeForecast(tx: Tx, metricId: string) {
  await requireRead(tx);
  const today = Math.floor(Date.now() / DAY) * DAY;
  const history = await daily(tx, metricId, today - 365 * DAY, today);
  const used = history.slice(Math.max(0, history.findIndex((n) => n > 0)));
  const made = history.some((n) => n > 0) ? forecast(used) : null;
  if (!made) return { forecast: null, reason: `at least ${MIN_DAYS + 7} days of history are needed` };
  const points = made.points.map((p) => ({ ...p, date: new Date(today + (p.day - 1) * DAY).toISOString().slice(0, 10) }));
  await tx.query(
    `INSERT INTO app.analytics_forecast (tenant_id, metric, method, history_days, backtest_error, points, made_by)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, app.current_principal())`,
    [metricId, made.method, made.historyDays, made.meanError, JSON.stringify(points)]);
  return { forecast: { ...made, points }, recent: used.slice(-28).map((value, i, a) => (
    { date: new Date(today - (a.length - i) * DAY).toISOString().slice(0, 10), value })) };
}

/** How earlier forecasts turned out. A rising error or few days inside the range means the method no longer fits. */
export async function forecastAccuracy(tx: Tx) {
  await requireRead(tx);
  const made = rows<{ metric: string; method: string; madeAt: Date; backtest: string; points: { date: string; value: number; low: number; high: number }[] }>(
    await tx.query(`SELECT metric, method, made_at AS "madeAt", backtest_error AS backtest, points FROM app.analytics_forecast
      ORDER BY made_at DESC LIMIT 20`));
  const today = Math.floor(Date.now() / DAY) * DAY;
  const out = [];
  for (const f of made) {
    const past = f.points.filter((p) => Date.parse(p.date) < today);
    if (!past.length) { out.push({ metric: f.metric, method: f.method, madeAt: f.madeAt, days: 0, meanError: null, insideRange: null, worse: false }); continue; }
    const actual = await daily(tx, f.metric, Date.parse(past[0]!.date), Date.parse(past.at(-1)!.date) + DAY);
    const error = past.reduce((s, p, i) => s + Math.abs(actual[i]! - p.value), 0) / past.length;
    const inside = past.filter((p, i) => actual[i]! >= p.low && actual[i]! <= p.high).length;
    out.push({ metric: f.metric, method: f.method, madeAt: f.madeAt, days: past.length, meanError: Math.round(error * 100) / 100,
      insideRange: `${inside} of ${past.length}`, worse: past.length >= 7 && (error > 2 * Number(f.backtest) || inside < past.length / 2) });
  }
  return out;
}

// ---- effort avoided -----------------------------------------------------------------------------------------------------
export async function setBaseline(tx: Tx, b: { operation: string; minutesLow: number; minutesHigh: number; hourlyCostMinor: number;
  currency: string; evidence: string }) {
  await tx.query("SELECT app.require('analytics.manage')");
  await tx.query("UPDATE app.analytics_baseline SET replaced_at = now() WHERE operation = $1 AND replaced_at IS NULL", [b.operation]);
  await tx.query(
    `INSERT INTO app.analytics_baseline (tenant_id, operation, minutes_low, minutes_high, hourly_cost_minor, currency, evidence, entered_by)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, app.current_principal())`,
    [b.operation, b.minutesLow, b.minutesHigh, b.hourlyCostMinor, b.currency, b.evidence]);
}

/** An estimate, never money saved: verified automated actions times the time a person was said to need for each. */
export async function savings(tx: Tx, days: number) {
  await requireRead(tx);
  if (!(days >= 1 && days <= 400)) throw new AnalyticsError("analytics: 1 to 400 days");
  const lines = rows(await tx.query(
    `SELECT b.operation, b.currency, b.minutes_low AS "minutesLow", b.minutes_high AS "minutesHigh",
       b.hourly_cost_minor::text AS "hourlyCostMinor", b.evidence, count(f.source_id)::int AS "verifiedAutomated",
       round(count(f.source_id) * b.minutes_low * b.hourly_cost_minor / 60.0)::text AS "lowMinor",
       round(count(f.source_id) * b.minutes_high * b.hourly_cost_minor / 60.0)::text AS "highMinor"
     FROM app.analytics_baseline b
     LEFT JOIN app.analytics_fact f ON f.tenant_id = b.tenant_id AND f.kind = 'action' AND f.dims ->> 'operation' = b.operation
       AND f.outcome = 'verified_success' AND 'automated' = ANY (f.flags) AND f.occurred_at > now() - make_interval(days => $1)
     WHERE b.replaced_at IS NULL GROUP BY b.tenant_id, b.id ORDER BY b.operation`, [days]));
  return { days, lines,
    assumptions: ["Each verified automated action would otherwise have taken a person the stated minutes.",
      "The time freed was usable for other work."],
    excluded: ["Building and running the automation", "Model and provider charges", "Correcting wrong results", "Reviewing and approving"] };
}
