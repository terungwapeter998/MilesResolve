// The only file other modules and hosts may import.
export { CAPABILITIES, SPLITS, datasetProblems, caseProblems, canonical, fromLegacy, type Capability, type DatasetDocument,
  type EvalCase, type Expect, type Severity } from "../domain/case.ts";
export * from "../domain/metrics.ts";
export { check, outcome, judgement, JUDGE_PROMPT, JUDGE_SCHEMA, RUBRIC_VERSION, DETERMINISTIC, REFERENCE, type Output,
  type Scores, type Judgement } from "../domain/score.ts";
export { buildReport, markdown, SMALL_SAMPLE, type Report, type Item, type Review, type RunMeta } from "../domain/report.ts";
export { compare, gate, profileProblems, type Profile, type Criterion, type Decision, type Regression, type Finding } from "../domain/gate.ts";
export { register, approveVersion, deprecateVersion, datasets, casesOf, annotate, adjudicate, agreement, createRun, runOf,
  cancelRun, review, publishReport, setBaseline, regressionFor, decideGate, maySee, reviewCases, runs, runResults, type Tx,
  type RunRow, type CaseForReview } from "../application/store.ts";
export { signalRows, assessSignals, type Observation, type SignalRow, type Assessed, type Thresholds } from "../domain/monitor.ts";
export { monitoring, setMonitoring, baselines, assess, takeBaseline, sample, samples, reviewSample, SAMPLE_VERDICTS,
  type Monitoring } from "../application/monitoring.ts";
export { execute, limitsOf, type Deps, type Target, type Judge, type Spent, type Limits } from "../application/run.ts";
export { loadScenarios, scenarioProblems, type Scenario } from "../application/scenarios.ts";
