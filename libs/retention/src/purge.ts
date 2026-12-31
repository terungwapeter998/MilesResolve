// The worker's retention sweep. Nothing is removed for a class until an operator has set its period, and the database
// re-checks every row it is asked to remove (libs/retention/sql/001_retention.sql).
type Db = { query(text: string, params?: unknown[]): Promise<unknown> };

export const RETENTION_CLASSES = ["ai_content", "audit", "events", "sessions", "idempotency"] as const;

/** As the maintenance role. Each batch is its own transaction; at most `maxBatches` of one class in a sweep. */
export async function purgeByRetention(maintenance: Db, batch = 500, maxBatches = 20): Promise<Record<string, number>> {
  const removed: Record<string, number> = {};
  for (const name of RETENTION_CLASSES) {
    let total = 0;
    for (let i = 0; i < maxBatches; i += 1) {
      const result = await maintenance.query("SELECT retention.purge($1, $2) AS n", [name, batch]);
      const n = Number((result as { rows: { n: number }[] }).rows[0]!.n);
      total += n;
      if (n === 0) break;
    }
    if (name === "ai_content") total += await derived(maintenance, batch, maxBatches);
    if (total > 0) removed[name] = total;
  }
  const evaluation = await evaluationData(maintenance, batch, maxBatches);
  if (evaluation > 0) removed.evaluation = evaluation;
  const decisions = await decisionRecords(maintenance, batch, maxBatches);
  if (decisions > 0) removed.decisions = decisions;
  return removed;
}

/** Decisions past the 'decisions' period. */
async function decisionRecords(maintenance: Db, batch: number, maxBatches: number): Promise<number> {
  let total = 0;
  for (let i = 0; i < maxBatches; i += 1) {
    const result = await maintenance.query("SELECT retention.purge_decisions($1) AS n", [batch]);
    const n = Number((result as { rows: { n: number }[] }).rows[0]!.n);
    total += n;
    if (n === 0) break;
  }
  return total;
}

/** Old evaluation data: by the 'evaluation' period, and by the period a dataset was registered with. */
async function evaluationData(maintenance: Db, batch: number, maxBatches: number): Promise<number> {
  let total = 0;
  for (let i = 0; i < maxBatches; i += 1) {
    const result = await maintenance.query("SELECT retention.purge_evaluation($1) AS n", [batch]);
    const n = Number((result as { rows: { n: number }[] }).rows[0]!.n);
    total += n;
    if (n === 0) break;
  }
  return total;
}

/** Kept answers, summaries and suggested operations: the same period as other model output. */
async function derived(maintenance: Db, batch: number, maxBatches: number): Promise<number> {
  let total = 0;
  for (let i = 0; i < maxBatches; i += 1) {
    const result = await maintenance.query("SELECT retention.purge_derived($1) AS n", [batch]);
    const n = Number((result as { rows: { n: number }[] }).rows[0]!.n);
    total += n;
    if (n === 0) break;
  }
  return total;
}
