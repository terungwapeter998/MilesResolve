// Saved and scheduled reports, and files. A report is read inside the product under the reader's permissions; nothing is sent.
import { metricOf } from "../domain/metrics.ts";
import { FORMATS, render, type Cell, type Format } from "../domain/files.ts";
import { AnalyticsError, compute, run, type Request } from "./query.ts";

interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;
type Result = Awaited<ReturnType<typeof compute>>;
export interface Item { metric: string; by: string | null; bucket: Request["bucket"] }
export const RUNS_KEPT_DAYS = 90;

const HEAD: Cell[] = ["measure", "version", "unit", "from", "to", "period starting", "group", "value", "out of", "data"];
export function tableOf(results: Result[], from: string, to: string): Cell[][] {
  return [HEAD, ...results.flatMap((r) => {
    const data = r.sources.map((s) => `${s.kind}:${s.status}`).join(" ");
    const base = [r.metric.name, r.metric.version, r.metric.unit, from, to];
    if (r.unavailable || r.points.length === 0) return [[...base, "", "", r.unavailable ? "not measured" : "nothing", "", data]];
    return r.points.map((p): Cell[] => [...base, p.bucket ? new Date(p.bucket).toISOString() : "", p.group ?? "",
      p.value ?? "no data", p.denominator, data]);
  })];
}
const file = (name: string, format: Format, table: Cell[][]) =>
  ({ filename: `${name.replace(/[^A-Za-z0-9 _-]/g, "_").slice(0, 60)}.${format}`, base64: render(format, table).toString("base64") });
const formatOf = (v: string): Format => {
  const f = FORMATS.find((x) => x === v);
  if (!f) throw new AnalyticsError("analytics: csv, xlsx or pdf");
  return f;
};
const logExport = (tx: Tx, metric: string, request: unknown, lines: number) =>
  tx.query("INSERT INTO app.analytics_export (tenant_id, metric, version, request, rows) VALUES (app.current_tenant(), $1, $2, $3, $4)",
    [metric, metricOf(metric)?.version ?? 0, JSON.stringify(request), lines]);

export async function exportFile(tx: Tx, r: Request, format: string) {
  await tx.query("SELECT app.require('analytics.export')");
  const chosen = formatOf(format);
  const result = await run(tx, r);
  if (result.unavailable) throw new AnalyticsError("analytics: there is nothing measured to export yet");
  const table = tableOf([result], r.from.toISOString(), r.to.toISOString());
  await logExport(tx, result.metric.id, { ...r, format: chosen }, table.length - 1);
  return file(`${result.metric.id}-v${result.metric.version}`, chosen, table);
}

export async function saveReport(tx: Tx, d: { name: string; items: Item[]; days: number; timezone: string; cadence: string; hour: number }) {
  await tx.query("SELECT app.require('analytics.export')");
  if (d.items.length < 1 || d.items.length > 20) throw new AnalyticsError("analytics: a report has 1 to 20 measures");
  for (const item of d.items) {
    const metric = metricOf(item.metric);
    if (!metric || (item.by !== null && !(metric.dims as readonly string[]).includes(item.by))) {
      throw new AnalyticsError("analytics: unknown measure or split");
    }
  }
  try { new Intl.DateTimeFormat("en", { timeZone: d.timezone }); } catch { throw new AnalyticsError("analytics: unknown time zone"); }
  await tx.query(
    `INSERT INTO app.analytics_report (tenant_id, owner, name, items, days, timezone, cadence, hour)
     VALUES (app.current_tenant(), app.current_principal(), $1, $2, $3, $4, $5, $6)`,
    [d.name, JSON.stringify(d.items), d.days, d.timezone, d.cadence, d.hour]);
}

export async function reports(tx: Tx) {
  await tx.query("SELECT app.require('analytics.export')");
  return {
    reports: rows(await tx.query(`SELECT id, name, items, days, timezone, cadence, hour, active, next_run_at AS "nextRunAt", owner
      FROM app.analytics_report ORDER BY created_at DESC LIMIT 100`)),
    runs: rows(await tx.query(`SELECT id, report_id AS "reportId", scheduled_for AS "scheduledFor", status, reason
      FROM app.analytics_report_run ORDER BY scheduled_for DESC LIMIT 100`)),
  };
}
export async function setReportActive(tx: Tx, id: string, active: boolean) {
  await tx.query("SELECT app.require('analytics.export')");
  await tx.query("UPDATE app.analytics_report SET active = $2 WHERE id = $1", [id, active]);
}

interface Saved { id: string; name: string; items: Item[]; days: number; timezone: string }
async function build(tx: Tx, report: Saved, end: Date) {
  const from = new Date(end.getTime() - report.days * 86_400_000);
  const results: Result[] = [];
  for (const item of report.items) {
    results.push(await compute(tx, { metric: item.metric, by: item.by, bucket: item.bucket, from, to: end, timezone: report.timezone }));
  }
  return tableOf(results, from.toISOString(), end.toISOString());
}

/** A saved report as of now, by a person. */
export async function reportFile(tx: Tx, id: string, format: string) {
  await tx.query("SELECT app.require('analytics.export')");
  await tx.query("SELECT app.require('analytics.read')");
  const chosen = formatOf(format);
  const report = rows<Saved>(await tx.query("SELECT id, name, items, days, timezone FROM app.analytics_report WHERE id = $1", [id]))[0];
  if (!report) throw new Error("no such report");
  const table = await build(tx, report, new Date());
  for (const item of report.items) await logExport(tx, item.metric, { report: id, format: chosen }, table.length - 1);
  return file(report.name, chosen, table);
}
/** A scheduled result, rendered when it is asked for, by someone allowed to export now. */
export async function runFile(tx: Tx, runId: string, format: string) {
  await tx.query("SELECT app.require('analytics.export')");
  const chosen = formatOf(format);
  const found = rows<{ name: string; content: Cell[][] | null; items: Item[] }>(await tx.query(
    `SELECT r.name, u.content, r.items FROM app.analytics_report_run u
     JOIN app.analytics_report r ON r.tenant_id = u.tenant_id AND r.id = u.report_id WHERE u.id = $1`, [runId]))[0];
  if (!found?.content) throw new Error("no such report run");
  await logExport(tx, found.items[0]!.metric, { run: runId, format: chosen }, found.content.length - 1);
  return file(found.name, chosen, found.content);
}

// ---- the scheduler: no person ------------------------------------------------------------------------------------------
export async function reportWorkspaces(maintenance: Tx) {
  return rows<{ tenant: string }>(await maintenance.query(
    "SELECT DISTINCT tenant_id AS tenant FROM app.analytics_report WHERE active AND next_run_at <= now()"));
}
/** Runs what is due once, however late. The owner's permission is checked now, not when the report was saved. */
export async function runDueReports(tx: Tx) {
  const due = rows<Saved & { due: Date; allowed: boolean }>(await tx.query(
    `SELECT id, name, items, days, timezone, next_run_at AS due,
       app.authz_holds(owner, 'analytics.export') AND app.authz_holds(owner, 'analytics.read') AS allowed
     FROM app.analytics_report WHERE active AND next_run_at <= now() ORDER BY next_run_at LIMIT 10 FOR UPDATE SKIP LOCKED`));
  for (const report of due) {
    // one report that cannot be built is recorded as failed and does not hold up the others
    let status = report.allowed ? "ok" : "skipped", reason: string | null = report.allowed ? null : "owner_not_permitted";
    let content: string | null = null;
    if (report.allowed) {
      await tx.query("SAVEPOINT report");
      try {
        content = JSON.stringify(await build(tx, report, report.due));
        // under the column's limit, with room for how the database counts it
        if (Buffer.byteLength(content) > 1_800_000) [status, reason, content] = ["failed", "too_large", null];
      } catch {
        await tx.query("ROLLBACK TO SAVEPOINT report");
        [status, reason] = ["failed", "could_not_be_built"];
      }
      await tx.query("RELEASE SAVEPOINT report");
    }
    await tx.query(
      `INSERT INTO app.analytics_report_run (tenant_id, report_id, scheduled_for, status, reason, content)
       VALUES (app.current_tenant(), $1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
      [report.id, report.due, status, reason, content]);
    // from now, so a scheduler that was down runs each report once, not once per missed day
    await tx.query("UPDATE app.analytics_report SET next_run_at = app.next_report_run(cadence, hour, timezone, now()) WHERE id = $1", [report.id]);
  }
  return due.length;
}
export async function purgeReportRuns(maintenance: Tx): Promise<number> {
  const done = await maintenance.query(
    `DELETE FROM app.analytics_report_run WHERE created_at < now() - make_interval(days => ${RUNS_KEPT_DAYS})`);
  return (done as { rowCount?: number }).rowCount ?? 0;
}
