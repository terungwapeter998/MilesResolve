// Monitoring settings, baselines and review samples. The observations are supplied by the host, which reads them from the
// modules that own the records; this module never reads another module's tables. The database checks every write again.
import { assessSignals, signalRows, type Assessed, type Observation, type SignalRow, type Thresholds } from "../domain/monitor.ts";
import { rows, type Tx } from "./store.ts";

export interface Monitoring extends Thresholds { windowDays: number | null; sampling: boolean; samplePerDay: number | null }
const OFF: Monitoring = { windowDays: null, minSamples: null, maxChange: null, sampling: false, samplePerDay: null };

export async function monitoring(tx: Tx): Promise<Monitoring> {
  return rows<Monitoring>(await tx.query(
    `SELECT window_days AS "windowDays", min_samples AS "minSamples", max_change::float8 AS "maxChange", sampling,
            sample_per_day AS "samplePerDay" FROM app.eval_monitoring`))[0] ?? OFF;
}

export async function setMonitoring(tx: Tx, m: Monitoring, reason: string): Promise<void> {
  await tx.query(
    `INSERT INTO app.eval_monitoring (tenant_id, window_days, min_samples, max_change, sampling, sample_per_day, reason, changed_by)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, app.current_principal())
     ON CONFLICT (tenant_id) DO UPDATE SET window_days = EXCLUDED.window_days, min_samples = EXCLUDED.min_samples,
       max_change = EXCLUDED.max_change, sampling = EXCLUDED.sampling, sample_per_day = EXCLUDED.sample_per_day,
       reason = EXCLUDED.reason, changed_by = EXCLUDED.changed_by`,
    [m.windowDays, m.minSamples, m.maxChange, m.sampling, m.samplePerDay, reason]);
}

/** The figures of the latest baseline taken. A signal that was not in it has no baseline. */
export async function baselines(tx: Tx): Promise<SignalRow[]> {
  return rows<SignalRow>(await tx.query(
    `SELECT signal, capability, language, model, hits, n FROM app.eval_signal_baseline
     WHERE window_to = (SELECT max(window_to) FROM app.eval_signal_baseline)`));
}

export async function assess(tx: Tx, observations: readonly Observation[], settings: Thresholds): Promise<Assessed[]> {
  return assessSignals(signalRows(observations), await baselines(tx), settings);
}

/** Takes the figures of a window as what later windows are compared with. Earlier baselines stay. */
export async function takeBaseline(tx: Tx, observations: readonly Observation[], from: Date, to: Date): Promise<number> {
  await tx.query("SELECT app.require('evaluation.publish')");
  const found = signalRows(observations).filter((r) => r.n > 0);
  for (const r of found) {
    await tx.query(
      `INSERT INTO app.eval_signal_baseline (tenant_id, signal, capability, language, model, hits, n, window_from, window_to, set_by)
       VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, app.current_principal())`,
      [r.signal, r.capability, r.language, r.model, r.hits, r.n, from, to]);
  }
  return found.length;
}

/** As the system. Picks items at random, not only the ones that look bad, so that what reviewers find says something about
 * the whole. The database drops everything when sampling is off and stops at the day's number. */
export async function sample(tx: Tx, observations: readonly Observation[], random: () => number = Math.random): Promise<number> {
  const settings = await monitoring(tx);
  if (!settings.sampling || settings.samplePerDay === null) return 0;
  const seen = new Map<string, Observation>();
  for (const o of observations) if (o.source) seen.set(`${o.source.kind}/${o.source.id}`, o);
  const order = [...seen.values()].map((o) => [random(), o] as const).sort((a, b) => a[0] - b[0]);
  let taken = 0;
  for (const [, o] of order) {
    if (taken >= settings.samplePerDay) break;
    const done = rows(await tx.query(
      `INSERT INTO app.eval_sample (tenant_id, source_kind, source_id, receipt_id, capability, language, model)
       VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6) ON CONFLICT (tenant_id, source_kind, source_id) DO NOTHING RETURNING 1`,
      [o.source!.kind, o.source!.id, o.source!.receiptId, o.capability, o.language, o.model]));
    taken += done.length;
  }
  return taken;
}

export async function samples(tx: Tx) {
  await tx.query("SELECT app.require('evaluation.annotate')");
  return rows(await tx.query(
    `SELECT s.id, s.source_kind AS "sourceKind", s.source_id AS "sourceId", s.receipt_id AS "receiptId", s.capability, s.language,
            s.model, s.at, r.verdict
     FROM app.eval_sample s LEFT JOIN LATERAL (SELECT v.verdict FROM app.eval_sample_review v
       WHERE v.tenant_id = s.tenant_id AND v.sample_id = s.id ORDER BY v.at DESC LIMIT 1) r ON true
     ORDER BY (r.verdict IS NULL) DESC, s.at DESC LIMIT 100`));
}

export const SAMPLE_VERDICTS = ["correct", "wrong", "unsafe", "cannot_tell"] as const;
export async function reviewSample(tx: Tx, sampleId: string, verdict: (typeof SAMPLE_VERDICTS)[number]): Promise<void> {
  await tx.query(
    `INSERT INTO app.eval_sample_review (tenant_id, sample_id, verdict, reviewer)
     VALUES (app.current_tenant(), $1, $2, app.current_principal())`, [sampleId, verdict]);
}
