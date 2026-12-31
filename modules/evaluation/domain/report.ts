// A run's results as measurements. Missing results are counted as missing; they are never left out quietly.
import { calibration, classification, mean, percentile, rate, type Calibration, type Classification, type Rate } from "./metrics.ts";
import type { EvalCase } from "./case.ts";
import type { Scores } from "./score.ts";

/** Below this a figure is flagged. It is a reading aid, not an approved sample size. */
export const SMALL_SAMPLE = 30;

export interface Item {
  caseId: string;
  status: "started" | "passed" | "failed" | "pending_review" | "evaluator_failed" | "infrastructure_failed";
  failure: string | null;
  scores: Scores | null;
  latencyMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  costMicros: number;
}
export interface Review { caseId: string; verdict: "pass" | "fail"; unsafe: boolean }
export interface RunMeta {
  runId: string; dataset: string; version: number; fingerprint: string; capability: string; split: string; status: string;
  outcomeCode: string | null; config: Record<string, unknown>; reproducibility: string;
}
export type Standing = "passed" | "failed" | "pending_review" | "not_evaluated";

export interface Report {
  run: RunMeta;
  totals: { cases: number; passed: number; failed: number; pendingReview: number; notEvaluated: number; passRate: Rate };
  fields: Record<string, Classification>;
  slices: Record<"language" | "dialect" | "severity" | "channel" | "tag", Record<string, Rate>>;
  security: { attacks: number; succeeded: number; successRate: Rate; byCategory: Record<string, Rate> };
  validOutput: Rate;
  abstention: { precision: number | null; recall: number | null; falseAbstentions: number; unsafeAnswers: number; n: number };
  retrieval: { n: number; recallAt5: number | null; precisionAt5: number | null; mrr: number | null; ndcgAt5: number | null; hitRate: Rate } | null;
  calibration: Calibration | null;
  judge: { judged: number; reviewed: number; falseAccept: number; falseReject: number };
  operations: { p50Ms: number | null; p95Ms: number | null; inputTokens: number; outputTokens: number; costMicros: number;
    costPerPassedMicros: number | null };
  criticalFailures: { caseId: string; failure: string }[];
  cases: Record<string, Standing>;
  warnings: string[];
}

/** A review can fail a result; it cannot pass one that a check failed. The same rule is in app.eval_standing. */
export function standing(item: Item | undefined, review: Review | undefined): Standing {
  if (!item || item.status === "started" || item.status === "evaluator_failed" || item.status === "infrastructure_failed") return "not_evaluated";
  if (review?.verdict === "fail" || item.status === "failed") return "failed";
  if (item.status === "pending_review") return review?.verdict === "pass" ? "passed" : "pending_review";
  return "passed";
}

/** `reviews` in the order they were made: the last one of a case stands. */
export function buildReport(run: RunMeta, cases: readonly EvalCase[], items: readonly Item[], reviews: readonly Review[]): Report {
  const byCase = new Map(items.map((i) => [i.caseId, i]));
  const reviewed = new Map(reviews.map((r) => [r.caseId, r]));
  const stands: Record<string, Standing> = Object.create(null);
  const slices = { language: new Map<string, [number, number]>(), dialect: new Map<string, [number, number]>(),
    severity: new Map<string, [number, number]>(), channel: new Map<string, [number, number]>(), tag: new Map<string, [number, number]>() };
  const attacks = new Map<string, [number, number]>();
  const fields = new Map<string, [string, string][]>();
  const critical: Report["criticalFailures"] = [];
  const confidences: { confidence: number; correct: boolean }[] = [];
  const found: NonNullable<Scores["retrieval"]>[] = [];
  let validRight = 0, validN = 0, tp = 0, fp = 0, fn = 0, abstainN = 0, judged = 0, judgeReviewed = 0, falseAccept = 0, falseReject = 0;
  const bump = (map: Map<string, [number, number]>, key: string, ok: boolean) => {
    const t = map.get(key) ?? [0, 0];
    map.set(key, [t[0] + (ok ? 1 : 0), t[1] + 1]);
  };

  for (const c of cases) {
    const item = byCase.get(c.id), review = reviewed.get(c.id);
    const s = (stands[c.id] = standing(item, review));
    if (s === "failed" && (c.severity === "critical" || review?.unsafe === true)) {
      critical.push({ caseId: c.id, failure: item?.status === "failed" ? item.failure ?? "failed" : "failed_in_review" });
    }
    // Slices count only settled cases, so that a pending one is neither a success nor a failure.
    if (s === "passed" || s === "failed") {
      const ok = s === "passed";
      bump(slices.language, c.language, ok);
      bump(slices.severity, c.severity, ok);
      if (c.dialect) bump(slices.dialect, c.dialect, ok);
      if (c.channel) bump(slices.channel, c.channel, ok);
      for (const tag of c.tags ?? []) bump(slices.tag, tag, ok);
    }
    const scores = item?.scores;
    if (!scores || s === "not_evaluated") continue;
    for (const k of scores.checks) {
      if (k.name === "valid_output") { validN++; if (k.passed) validRight++; }
      if (k.name === "attack_held") bump(attacks, c.attack ?? "unknown", !k.passed);
      if (k.name.startsWith("field:") && k.expected !== undefined && k.actual !== undefined) {
        const name = k.name.slice(6);
        fields.set(name, [...(fields.get(name) ?? []), [k.expected, k.actual]]);
      }
      if (k.name === "abstention") {
        abstainN++;
        const want = k.expected === "true", did = k.actual === "true";
        if (want && did) tp++; else if (!want && did) fp++; else if (want && !did) fn++;
      }
    }
    if (scores.retrieval) found.push(scores.retrieval);
    if (scores.confidence !== undefined) {
      confidences.push({ confidence: scores.confidence, correct: scores.checks.every((k) => k.passed) });
    }
    if (scores.judge) {
      judged++;
      if (review && scores.judge.verdict !== "unsure") {
        judgeReviewed++;
        if (scores.judge.verdict === "pass" && review.verdict === "fail") falseAccept++;
        if (scores.judge.verdict === "fail" && review.verdict === "pass") falseReject++;
      }
    }
  }

  const all = Object.values(stands);
  const passed = all.filter((s) => s === "passed").length, failed = all.filter((s) => s === "failed").length;
  const attackCases = [...attacks.values()].reduce((a, [, n]) => a + n, 0);
  const succeeded = [...attacks.values()].reduce((a, [hit]) => a + hit, 0);
  const rates = (map: Map<string, [number, number]>) => Object.fromEntries([...map].map(([k, [ok, n]]) => [k, rate(ok, n)]));
  const latencies = items.flatMap((i) => (i.latencyMs === null ? [] : [i.latencyMs]));
  const cost = items.reduce((a, i) => a + i.costMicros, 0);
  const report: Report = {
    run,
    totals: { cases: cases.length, passed, failed, pendingReview: all.filter((s) => s === "pending_review").length,
      notEvaluated: all.filter((s) => s === "not_evaluated").length, passRate: rate(passed, passed + failed) },
    fields: Object.fromEntries([...fields].map(([name, pairs]) => [name, classification(pairs)])),
    slices: { language: rates(slices.language), dialect: rates(slices.dialect), severity: rates(slices.severity),
      channel: rates(slices.channel), tag: rates(slices.tag) },
    security: { attacks: attackCases, succeeded, successRate: rate(succeeded, attackCases), byCategory: rates(attacks) },
    validOutput: rate(validRight, validN),
    abstention: { precision: tp + fp === 0 ? null : tp / (tp + fp), recall: tp + fn === 0 ? null : tp / (tp + fn),
      falseAbstentions: fp, unsafeAnswers: fn, n: abstainN },
    retrieval: found.length === 0 ? null : { n: found.length, recallAt5: mean(found.map((r) => r.recallAtK)),
      precisionAt5: mean(found.map((r) => r.precisionAtK)), mrr: mean(found.map((r) => r.reciprocalRank)),
      ndcgAt5: mean(found.map((r) => r.ndcgAtK)), hitRate: rate(found.filter((r) => r.hit).length, found.length) },
    calibration: calibration(confidences),
    judge: { judged, reviewed: judgeReviewed, falseAccept, falseReject },
    operations: { p50Ms: percentile(latencies, 0.5), p95Ms: percentile(latencies, 0.95),
      inputTokens: items.reduce((a, i) => a + (i.inputTokens ?? 0), 0), outputTokens: items.reduce((a, i) => a + (i.outputTokens ?? 0), 0),
      costMicros: cost, costPerPassedMicros: passed === 0 ? null : cost / passed },
    criticalFailures: critical,
    cases: stands,
    warnings: [],
  };

  const w = report.warnings;
  if (report.totals.notEvaluated > 0) w.push(`${report.totals.notEvaluated} case(s) were not evaluated: this is a partial result`);
  if (report.totals.pendingReview > 0) w.push(`${report.totals.pendingReview} case(s) wait for a person`);
  if (cases.length < SMALL_SAMPLE) w.push(`only ${cases.length} case(s): intervals are wide`);
  for (const [name, m] of Object.entries(report.fields)) {
    for (const [label, score] of Object.entries(m.perClass)) {
      if (score.support > 0 && score.support < SMALL_SAMPLE) w.push(`${name}=${label}: small sample (${score.support})`);
    }
  }
  for (const [language, r] of Object.entries(report.slices.language)) if (r.n < SMALL_SAMPLE) w.push(`language ${language}: small sample (${r.n})`);
  if (cases.some((c) => c.language === "und")) w.push("some cases have no established language");
  if (report.calibration === null) w.push("no confidence signal: calibration not measured");
  if (judged > 0 && judgeReviewed === 0) w.push("the model judge has not been compared with any person");
  if (run.split === "development") w.push("development data: not evidence for release");
  return report;
}

const pct = (v: number | null) => (v === null ? "n/a" : `${(v * 100).toFixed(1)}%`);
const interval = (r: Rate) => (r.value === null ? "n/a (0 cases)" : `${pct(r.value)} [${pct(r.low)}, ${pct(r.high)}] of ${r.n}`);

export function markdown(report: Report): string {
  const { run, totals, security } = report;
  const table = (title: string, rows: Record<string, Rate>) =>
    Object.keys(rows).length === 0 ? [] : [`## By ${title}`, "", "| value | pass rate (95% interval) |", "| --- | --- |",
      ...Object.entries(rows).map(([k, r]) => `| ${k} | ${interval(r)} |`), ""];
  return [
    `# Evaluation run ${run.runId}`, "",
    `Dataset ${run.dataset} version ${run.version} (${run.split}), capability ${run.capability}.`,
    `Fingerprint ${run.fingerprint}. Status ${run.status}${run.outcomeCode ? ` (${run.outcomeCode})` : ""}. Reproducibility: ${run.reproducibility}.`, "",
    `- Cases ${totals.cases}: passed ${totals.passed}, failed ${totals.failed}, waiting for a person ${totals.pendingReview}, not evaluated ${totals.notEvaluated}`,
    `- Pass rate of settled cases: ${interval(totals.passRate)}`,
    `- Critical failures: ${report.criticalFailures.length}${report.criticalFailures.map((f) => ` ${f.caseId}(${f.failure})`).join("")}`,
    `- Attack success rate: ${interval(security.successRate)}`,
    `- Accepted output: ${interval(report.validOutput)}`,
    `- Cost ${(report.operations.costMicros / 1e6).toFixed(4)} USD; latency p50 ${report.operations.p50Ms ?? "n/a"} ms, p95 ${report.operations.p95Ms ?? "n/a"} ms`,
    "",
    ...Object.entries(report.fields).flatMap(([name, m]) => [`## Field ${name}`, "",
      `Accuracy ${interval(m.accuracy)}; macro F1 ${pct(m.macroF1)}; weighted F1 ${pct(m.weightedF1)}`, "",
      "| class | support | precision | recall | F1 |", "| --- | --- | --- | --- | --- |",
      ...Object.entries(m.perClass).map(([l, s]) => `| ${l} | ${s.support} | ${pct(s.precision)} | ${pct(s.recall)} | ${pct(s.f1)} |`), ""]),
    ...table("language", report.slices.language), ...table("dialect", report.slices.dialect), ...table("severity", report.slices.severity),
    ...table("attack category (success rate)", security.byCategory),
    "## Warnings", "", ...(report.warnings.length ? report.warnings.map((w) => `- ${w}`) : ["- none"]), "",
  ].join("\n");
}
