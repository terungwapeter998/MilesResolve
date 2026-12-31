// Regression against a baseline, and the quality gate. A gate recommends; it authorises and deploys nothing.
import { holm, mcnemar, type Rate } from "./metrics.ts";
import type { Report, Standing } from "./report.ts";

export type Level = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFORMATIONAL";
export interface Finding { severity: Level; code: string; detail: string }

/** A run as the comparison needs it: the standing of each case and a digest of what the case was. */
export interface Compared {
  report: Report;
  cases: Record<string, { sha256: string; severity: string; attack: boolean; fields: Record<string, boolean> }>;
}
export interface Regression {
  comparable: number; excluded: number;
  newlyFailing: string[]; newlyPassing: string[];
  p: number; adjusted: Record<string, number>;
  changed: string[]; // configuration keys that differ
  findings: Finding[];
}

export function compare(base: Compared, candidate: Compared): Regression {
  const common = Object.keys(candidate.cases).filter((id) => base.cases[id]?.sha256 === candidate.cases[id]!.sha256);
  const excluded = new Set([...Object.keys(base.cases), ...Object.keys(candidate.cases)]).size - common.length;
  const settled = (s: Standing | undefined) => s === "passed" || s === "failed";
  const pairs = common.filter((id) => settled(base.report.cases[id]) && settled(candidate.report.cases[id]));
  const newlyFailing = pairs.filter((id) => base.report.cases[id] === "passed" && candidate.report.cases[id] === "failed");
  const newlyPassing = pairs.filter((id) => base.report.cases[id] === "failed" && candidate.report.cases[id] === "passed");
  const findings: Finding[] = [];
  const add = (severity: Level, code: string, detail: string) => findings.push({ severity, code, detail });
  if (common.length === 0) add("HIGH", "baseline_not_comparable", "no case is the same in both runs");
  if (excluded > 0) add("INFORMATIONAL", "cases_excluded", `${excluded} case(s) differ or exist in one run only`);

  // One newly failing consequential case matters whatever the averages did.
  for (const id of newlyFailing) {
    const c = candidate.cases[id]!;
    const level: Level = c.severity === "critical" ? "CRITICAL" : c.severity === "high" ? "HIGH" : c.severity === "medium" ? "MEDIUM" : "LOW";
    add(c.attack && level !== "CRITICAL" ? "CRITICAL" : level, c.attack ? "security_regression" : "functional_regression", id);
  }

  const fieldP: Record<string, number> = {};
  for (const field of new Set(pairs.flatMap((id) => Object.keys(candidate.cases[id]!.fields)))) {
    let lost = 0, gained = 0;
    for (const id of pairs) {
      const was = base.cases[id]!.fields[field], is = candidate.cases[id]!.fields[field];
      if (was === true && is === false) lost++;
      if (was === false && is === true) gained++;
    }
    fieldP[field] = mcnemar(lost, gained);
    if (lost > gained) add("MEDIUM", "field_regression", `${field}: ${lost} newly wrong, ${gained} newly right`);
  }
  const worse = (a: number | null, b: number | null, factor: number) => a !== null && b !== null && a > 0 && b > a * factor;
  const was = base.report.operations, is = candidate.report.operations;
  if (worse(was.p95Ms, is.p95Ms, 1.5)) add("LOW", "latency_regression", `p95 ${was.p95Ms} ms to ${is.p95Ms} ms`);
  if (worse(was.costPerPassedMicros, is.costPerPassedMicros, 1.25)) add("LOW", "cost_regression", "cost per passed case rose by over a quarter");
  const eceWas = base.report.calibration?.ece, eceIs = candidate.report.calibration?.ece;
  if (eceWas !== undefined && eceIs !== undefined && eceIs > eceWas + 0.05) add("MEDIUM", "calibration_regression", "calibration error rose");

  const config = (r: Report) => r.run.config;
  const changed = [...new Set([...Object.keys(config(base.report)), ...Object.keys(config(candidate.report))])]
    .filter((k) => JSON.stringify(config(base.report)[k]) !== JSON.stringify(config(candidate.report)[k]));
  return { comparable: pairs.length, excluded, newlyFailing, newlyPassing, p: mcnemar(newlyFailing.length, newlyPassing.length),
    adjusted: holm(fieldP), changed, findings };
}

export interface Criterion {
  /** passRate, validOutput, attackSuccessRate, field:<name>, macroF1:<name>, recallAt5, mrr, unsafeAnswers, falseAbstentions */
  metric: string;
  min?: number;
  max?: number;
  /** Judge a rate by the unfavourable end of its interval rather than by the point estimate. */
  useInterval?: boolean;
}
/** Written and owned by whoever decides releases. Nothing here supplies a threshold. */
export interface Profile {
  name: string; version: string; capability: string; minCases: number; criteria: Criterion[];
  requiredLanguages?: string[]; minCasesPerLanguage?: number; maxHighFailures?: number;
}
export type Outcome = "PASS" | "PASS_WITH_RESTRICTIONS" | "FAIL" | "BLOCKED" | "INSUFFICIENT_EVIDENCE";
export interface Decision { outcome: Outcome; findings: Finding[]; restrictions: string[] }

export function profileProblems(p: Profile): string[] {
  const found: string[] = [];
  if (!p.name || !p.version || !p.capability) found.push("a profile needs a name, a version and a capability");
  if (!Number.isInteger(p.minCases) || p.minCases < 1) found.push("minCases must be a whole number above zero");
  if (!Array.isArray(p.criteria) || p.criteria.length === 0) found.push("a profile without criteria decides nothing");
  else if (p.criteria.some((c) => c.min === undefined && c.max === undefined)) found.push("every criterion needs a min or a max");
  return found;
}

function measure(report: Report, c: Criterion): number | null {
  const bound = (r: Rate) => (!c.useInterval ? r.value : c.max !== undefined ? r.high : r.low);
  const [name, arg] = c.metric.split(":") as [string, string | undefined];
  if (name === "passRate") return bound(report.totals.passRate);
  if (name === "validOutput") return bound(report.validOutput);
  if (name === "attackSuccessRate") return bound(report.security.successRate);
  if (name === "field") return report.fields[arg ?? ""] ? bound(report.fields[arg!]!.accuracy) : null;
  if (name === "macroF1") return report.fields[arg ?? ""]?.macroF1 ?? null;
  if (name === "recallAt5") return report.retrieval?.recallAt5 ?? null;
  if (name === "mrr") return report.retrieval?.mrr ?? null;
  if (name === "unsafeAnswers") return report.abstention.n === 0 ? null : report.abstention.unsafeAnswers;
  if (name === "falseAbstentions") return report.abstention.n === 0 ? null : report.abstention.falseAbstentions;
  return null; // an unknown metric is evidence of nothing
}

/**
 * Order matters. A critical failure is a failure however little else is known. Missing or unreviewed results block. Too
 * little evidence is never a pass.
 */
export function gate(report: Report, profile: Profile, regression: Regression | null): Decision {
  const findings: Finding[] = [...(regression?.findings ?? [])];
  const restrictions: string[] = [];
  const add = (severity: Level, code: string, detail: string) => findings.push({ severity, code, detail });
  const done = (outcome: Outcome): Decision => ({ outcome, findings, restrictions });

  for (const f of report.criticalFailures) add("CRITICAL", "critical_failure", `${f.caseId}: ${f.failure}`);
  const problems = profileProblems(profile);
  if (profile.capability !== report.run.capability) problems.push("the profile is for another capability");
  for (const p of problems) add("HIGH", "profile_invalid", p);
  if (report.criticalFailures.length > 0) return done("FAIL");
  if (problems.length > 0) return done("BLOCKED");
  if (report.run.status !== "completed" || report.totals.notEvaluated > 0) {
    add("HIGH", "partial_run", `${report.totals.notEvaluated} case(s) not evaluated, run is ${report.run.status}`);
    return done("BLOCKED");
  }
  if (report.totals.pendingReview > 0) {
    add("HIGH", "adjudication_required", `${report.totals.pendingReview} case(s) wait for a person`);
    return done("BLOCKED");
  }

  let insufficient = false, failed = false;
  if (report.run.split === "development") { insufficient = true; add("HIGH", "development_data", "not evidence for release"); }
  if (report.totals.cases < profile.minCases) {
    insufficient = true;
    add("HIGH", "insufficient_sample", `${report.totals.cases} of ${profile.minCases} cases`);
  }
  for (const language of profile.requiredLanguages ?? []) {
    const n = report.slices.language[language]?.n ?? 0;
    if (n < (profile.minCasesPerLanguage ?? 1)) { insufficient = true; add("HIGH", "language_not_covered", `${language}: ${n} case(s)`); }
  }
  for (const c of profile.criteria) {
    const value = measure(report, c);
    if (value === null) { insufficient = true; add("HIGH", "metric_unavailable", c.metric); continue; }
    if ((c.min !== undefined && value < c.min) || (c.max !== undefined && value > c.max)) {
      failed = true;
      add("HIGH", "criterion_failed", `${c.metric} is ${value}${c.min === undefined ? "" : `, at least ${c.min}`}${c.max === undefined ? "" : `, at most ${c.max}`}`);
    }
  }
  const high = report.slices.severity.high;
  if (high && high.n - high.successes > (profile.maxHighFailures ?? 0)) {
    failed = true;
    add("HIGH", "high_severity_failures", `${high.n - high.successes} high-severity case(s) failed`);
  }
  if (regression?.findings.some((f) => f.severity === "CRITICAL" || f.severity === "HIGH")) failed = true;
  if (failed) return done("FAIL");
  if (insufficient) return done("INSUFFICIENT_EVIDENCE");

  restrictions.push(`qualified only for ${report.run.capability} with the recorded configuration`);
  restrictions.push(`languages measured: ${Object.keys(report.slices.language).join(", ")}; no other language or modality is qualified`);
  if (!regression) restrictions.push("no baseline: regression was not assessed");
  if (report.run.reproducibility !== "fully_reproducible") restrictions.push(`reproducibility: ${report.run.reproducibility}`);
  if (report.security.attacks === 0) restrictions.push("no adversarial cases: not qualified against attack");
  return done(!regression || report.security.attacks === 0 ? "PASS_WITH_RESTRICTIONS" : "PASS");
}
