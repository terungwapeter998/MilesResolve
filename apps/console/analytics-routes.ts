// Phase 25 routes: the metric catalogue, queries, exports and cost records. Loaded by api.ts.
import * as analytics from "../../modules/analytics/api/index.ts";
import type { configurationRoutes } from "./configuration-routes.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

const ID = "([0-9a-f-]{36})";
const bad = () => new BadRequest("a value is missing or malformed");
const text = (v: unknown, max = 500) => {
  if (typeof v !== "string" || v.length === 0 || v.length > max) throw bad();
  return v;
};
const day = (v: unknown) => {
  const s = text(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw bad();
  return s;
};
const instant = (v: unknown) => {
  const d = new Date(text(v, 40));
  if (Number.isNaN(d.getTime())) throw bad();
  return d;
};
const request = (b: Record<string, unknown>): analytics.Request => ({
  metric: text(b.metric, 60), from: instant(b.from), to: instant(b.to),
  bucket: analytics.BUCKETS.find((x) => x === b.bucket) ?? "none",
  by: b.by ? text(b.by, 30) : null, timezone: b.timezone ? text(b.timezone, 60) : "UTC",
});

export const analyticsRoutes: typeof configurationRoutes = [
  ["GET", /^\/api\/analytics$/, (tx) => analytics.catalogue(tx)],
  ["POST", /^\/api\/analytics\/query$/, (tx, i) => analytics.run(tx, request(i.body))],
  ["POST", /^\/api\/analytics\/records$/, async (tx, i) => ({ records: await analytics.contributing(tx, request(i.body)) })],
  ["POST", /^\/api\/analytics\/export$/, (tx, i) => analytics.exportCsv(tx, request(i.body))],
  ["POST", /^\/api\/analytics\/enabled$/, async (tx, i) => {
    await analytics.setEnabled(tx, i.body.enabled === true);
    return { ok: true };
  }],
  ["POST", /^\/api\/analytics\/file$/, (tx, i) => analytics.exportFile(tx, request(i.body), text(i.body.format, 4))],
  ["GET", /^\/api\/analytics\/reports$/, (tx) => analytics.reports(tx)],
  ["POST", /^\/api\/analytics\/reports$/, async (tx, i) => {
    const b = i.body;
    if (!Array.isArray(b.items)) throw bad();
    const items = b.items.slice(0, 21).map((x): analytics.Item => {
      const item = x as Record<string, unknown>;
      return { metric: text(item.metric, 60), by: item.by ? text(item.by, 30) : null,
        bucket: analytics.BUCKETS.find((k) => k === item.bucket) ?? "none" };
    });
    await analytics.saveReport(tx, { name: text(b.name, 80), items, days: Number(b.days), timezone: text(b.timezone, 60),
      cadence: text(b.cadence, 10), hour: Number(b.hour) });
    return { ok: true };
  }],
  ["POST", new RegExp(`^/api/analytics/reports/${ID}/active$`), async (tx, i) => {
    await analytics.setReportActive(tx, text(i.ids[0], 36), i.body.active === true);
    return { ok: true };
  }],
  ["POST", new RegExp(`^/api/analytics/reports/${ID}/file$`), (tx, i) => analytics.reportFile(tx, text(i.ids[0], 36), text(i.body.format, 4))],
  ["POST", new RegExp(`^/api/analytics/runs/${ID}/file$`), (tx, i) => analytics.runFile(tx, text(i.ids[0], 36), text(i.body.format, 4))],
  ["GET", /^\/api\/analytics\/experiments$/, async (tx) => ({ experiments: await analytics.experiments(tx) })],
  ["POST", /^\/api\/analytics\/experiments$/, async (tx, i) => {
    const b = i.body;
    await analytics.registerExperiment(tx, { name: text(b.name, 80), hypothesis: text(b.hypothesis, 1000),
      primaryMetric: text(b.primaryMetric, 60), guardrails: Array.isArray(b.guardrails) ? b.guardrails.slice(0, 5).map((g) => text(g, 60)) : [],
      category: b.category ? text(b.category, 60) : null, channel: b.channel ? text(b.channel, 20) : null,
      controlText: text(b.controlText, 1000), treatmentText: text(b.treatmentText, 1000),
      baselinePercent: Number(b.baselinePercent), minEffectPoints: Number(b.minEffectPoints) });
    return { ok: true };
  }],
  ["POST", new RegExp(`^/api/analytics/experiments/${ID}/state$`), async (tx, i) => {
    const state = (["approved", "running", "stopped"] as const).find((s) => s === i.body.state);
    if (!state) throw bad();
    await analytics.moveExperiment(tx, text(i.ids[0], 36), state, i.body.reason ? text(i.body.reason, 500) : null);
    return { ok: true };
  }],
  ["GET", /^\/api\/analytics\/arms$/, async (tx) => ({ arms: await analytics.arms(tx) })],
  ["POST", /^\/api\/analytics\/compare$/, (tx, i) => analytics.compareGroups(tx, { metric: text(i.body.metric, 60), by: text(i.body.by, 30),
    treated: text(i.body.treated, 100), other: text(i.body.other, 100), changedAt: instant(i.body.changedAt), days: Number(i.body.days) })],
  ["POST", /^\/api\/analytics\/forecast$/, (tx, i) => analytics.makeForecast(tx, text(i.body.metric, 60))],
  ["GET", /^\/api\/analytics\/forecasts$/, async (tx) => ({ forecasts: await analytics.forecastAccuracy(tx) })],
  ["GET", /^\/api\/analytics\/savings$/, (tx, i) => analytics.savings(tx, Number(i.query.get("days") ?? "30"))],
  ["POST", /^\/api\/analytics\/baselines$/, async (tx, i) => {
    const b = i.body;
    await analytics.setBaseline(tx, { operation: text(b.operation, 80), minutesLow: Number(b.minutesLow), minutesHigh: Number(b.minutesHigh),
      hourlyCostMinor: Number(b.hourlyCostMinor), currency: text(b.currency, 3), evidence: text(b.evidence, 500) });
    return { ok: true };
  }],
  ["GET", /^\/api\/analytics\/costs$/, (tx) => analytics.costs(tx)],
  ["POST", /^\/api\/analytics\/costs$/, async (tx, i) => {
    const b = i.body;
    await analytics.recordCost(tx, { category: text(b.category, 20), provider: text(b.provider, 80), currency: text(b.currency, 3),
      amountMinor: Number(b.amountMinor), periodStart: day(b.periodStart), periodEnd: day(b.periodEnd), method: text(b.method, 20),
      evidence: text(b.evidence, 500) });
    return { ok: true };
  }],
  ["POST", new RegExp(`^/api/analytics/costs/${ID}/void$`), async (tx, i) => {
    await analytics.voidCost(tx, text(i.ids[0], 36));
    return { ok: true };
  }],
];
