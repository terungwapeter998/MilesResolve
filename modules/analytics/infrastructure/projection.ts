// Rebuilds facts from the records that own them. Each pass is an upsert keyed by the source record, so a repeat, a late
// record or a correction changes the fact and never adds a second one. Run by the worker with no person attached.
import type { Kind } from "../domain/metrics.ts";

interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;

export const TRANSFORM_VERSION = 1;
export const KEPT_DAYS = 400, ROUTINE_DAYS = 35;

// Each select yields: source_id, occurred_at, finished_at, dims, state, outcome, duration_seconds, response_seconds, flags,
// amount_micros, tokens. $1 is the earliest change to look at.
const none = "NULL::numeric AS response_seconds, '{}'::text[] AS flags, NULL::bigint AS amount_micros, NULL::bigint AS tokens";
export const SOURCES: Record<Kind, string> = {
  case: `SELECT c.id::text AS source_id, c.created_at AS occurred_at, c.resolved_at AS finished_at,
      jsonb_strip_nulls(jsonb_build_object('priority', c.priority::text, 'category', g.code, 'queue', q.name, 'channel', n.channel,
        'language', c.language, 'origin', c.origin)) AS dims,
      c.state,
      CASE WHEN c.state = 'cancelled' OR c.outcome IN ('duplicate', 'merged', 'invalid') THEN 'not_applicable'
           WHEN c.outcome = 'no_response' THEN 'unknown'
           WHEN c.reopen_count > 0 AND c.state NOT IN ('resolved', 'closed') THEN 'reversed'
           WHEN c.state NOT IN ('resolved', 'closed') THEN 'not_established'
           WHEN o.state = 'succeeded' THEN 'verified_success'
           WHEN o.state = 'failed' THEN 'unsuccessful'
           WHEN o.state IN ('accepted', 'unknown', 'executing', 'retrying') THEN 'pending_verification'
           WHEN r.confirmation_receipt_id IS NOT NULL THEN 'customer_confirmed'
           ELSE 'unverified' END AS outcome,
      extract(epoch FROM c.resolved_at - c.created_at)::numeric AS duration_seconds,
      extract(epoch FROM c.first_responded_at - c.created_at)::numeric AS response_seconds,
      array_remove(ARRAY[
        CASE WHEN c.reopen_count > 0 THEN 'reopened' END,
        CASE WHEN c.resolved_at IS NOT NULL OR c.reopen_count > 0 THEN 'was_resolved' END,
        CASE WHEN c.response_breached_at IS NOT NULL OR c.resolution_breached_at IS NOT NULL THEN 'breached' END,
        CASE WHEN c.sla IS NOT NULL THEN 'has_sla' END,
        CASE WHEN c.customer_id IS NOT NULL THEN 'customer_known' END,
        CASE WHEN EXISTS (SELECT 1 FROM app.support_case p WHERE p.tenant_id = c.tenant_id AND p.customer_id = c.customer_id
          AND p.id <> c.id AND p.created_at < c.created_at AND p.created_at >= c.created_at - interval '7 days') THEN 'repeat_contact' END
      ], NULL) AS flags,
      NULL::bigint AS amount_micros, NULL::bigint AS tokens
    FROM app.support_case c
    LEFT JOIN app.support_category g ON g.tenant_id = c.tenant_id AND g.id = c.category_id
    LEFT JOIN app.support_queue q ON q.tenant_id = c.tenant_id AND q.id = c.queue_id
    LEFT JOIN app.inbound_connection n ON n.tenant_id = c.tenant_id AND n.id = c.connection_id
    LEFT JOIN app.case_resolution r ON r.tenant_id = c.tenant_id AND r.case_id = c.id AND r.state = 'accepted'
    LEFT JOIN app.operation o ON o.tenant_id = r.tenant_id AND o.id = r.operation_id
    WHERE c.created_at >= $1 OR c.updated_at >= $1`,
  action: `SELECT o.id::text AS source_id, o.created_at AS occurred_at, o.finished_at,
      jsonb_build_object('operation', o.operation, 'by', CASE WHEN o.workflow_run_id IS NULL THEN 'person' ELSE 'workflow' END) AS dims,
      o.state,
      CASE WHEN o.state = 'succeeded' THEN 'verified_success' WHEN o.state = 'failed' THEN 'verified_failure'
           WHEN o.state = 'unknown' THEN 'unknown' WHEN o.state = 'accepted' THEN 'pending_verification'
           WHEN o.state IN ('denied', 'rejected', 'cancelled', 'expired') THEN 'not_executed' ELSE 'pending' END AS outcome,
      extract(epoch FROM o.finished_at - o.created_at)::numeric AS duration_seconds, NULL::numeric AS response_seconds,
      CASE WHEN o.workflow_run_id IS NULL THEN '{}'::text[] ELSE ARRAY['automated'] END AS flags,
      NULL::bigint AS amount_micros, NULL::bigint AS tokens
    FROM app.operation o WHERE o.created_at >= $1 OR o.finished_at >= $1`,
  ai_attempt: `SELECT a.id::text AS source_id, a.started_at AS occurred_at, a.finished_at,
      jsonb_build_object('model', a.model, 'task', t.task) AS dims, coalesce(a.outcome, 'in_flight') AS state,
      CASE WHEN a.outcome IS NULL THEN 'pending' WHEN a.outcome = 'ok' THEN 'ok' WHEN a.outcome = 'submission_unknown' THEN 'unknown'
           ELSE 'failed' END AS outcome,
      (a.latency_ms / 1000.0)::numeric AS duration_seconds, NULL::numeric AS response_seconds,
      array_remove(ARRAY[CASE WHEN a.estimated THEN 'cost_estimated' END, CASE WHEN a.cost_micros IS NULL THEN 'unpriced' END], NULL) AS flags,
      a.cost_micros AS amount_micros, (a.input_tokens + a.output_tokens)::bigint AS tokens
    FROM app.ai_attempt a JOIN app.ai_task t ON t.tenant_id = a.tenant_id AND t.id = a.task_id
    WHERE a.started_at >= $1 OR a.finished_at >= $1`,
  ai_review: `SELECT p.id::text AS source_id, p.created_at AS occurred_at, p.reviewed_at AS finished_at,
      jsonb_build_object('proposal', p.kind) AS dims, p.state, NULL::text AS outcome,
      extract(epoch FROM p.reviewed_at - p.created_at)::numeric AS duration_seconds, ${none}
    FROM app.ai_proposal p WHERE p.created_at >= $1 OR p.reviewed_at >= $1`,
  workflow: `SELECT w.id::text AS source_id, w.created_at AS occurred_at, w.finished_at,
      jsonb_build_object('workflow', w.name) AS dims, w.state, w.outcome_code AS outcome,
      extract(epoch FROM w.finished_at - w.created_at)::numeric AS duration_seconds, ${none}
    FROM app.workflow_run w WHERE w.created_at >= $1 OR w.finished_at >= $1 OR w.finished_at IS NULL`,
  policy: `SELECT d.id::text AS source_id, d.created_at AS occurred_at, d.created_at AS finished_at,
      jsonb_build_object('stage', d.stage) AS dims, d.effect AS state, NULL::text AS outcome, NULL::numeric AS duration_seconds, ${none}
    FROM app.policy_decision d WHERE d.created_at >= $1`,
  agent: `SELECT g.task_id::text AS source_id, g.created_at AS occurred_at, g.updated_at AS finished_at, '{}'::jsonb AS dims, g.state,
      nullif(g.reason, '') AS outcome, extract(epoch FROM g.updated_at - g.created_at)::numeric AS duration_seconds, ${none}
    FROM app.agent_run g WHERE g.created_at >= $1 OR g.updated_at >= $1`,
  sync: `SELECT s.id::text AS source_id, s.created_at AS occurred_at, s.finished_at, jsonb_build_object('connector', i.connector) AS dims,
      s.state, s.error AS outcome, extract(epoch FROM s.finished_at - s.created_at)::numeric AS duration_seconds, ${none}
    FROM app.integration_sync s JOIN app.integration_installation i ON i.tenant_id = s.tenant_id AND i.id = s.installation_id
    WHERE s.created_at >= $1 OR s.finished_at >= $1 OR s.finished_at IS NULL`,
  message: `SELECT r.id::text AS source_id, r.received_at AS occurred_at, r.received_at AS finished_at,
      jsonb_build_object('channel', n.channel) AS dims, r.status AS state, NULL::text AS outcome, NULL::numeric AS duration_seconds, ${none}
    FROM app.inbound_receipt r JOIN app.inbound_connection n ON n.tenant_id = r.tenant_id AND n.id = r.connection_id
    WHERE r.received_at >= $1`,
  continuity: `SELECT d.id::text AS source_id, d.at AS occurred_at, d.at AS finished_at, jsonb_build_object('evidence', d.evidence) AS dims,
      d.outcome AS state, NULL::text AS outcome, NULL::numeric AS duration_seconds, ${none}
    FROM app.continuity_decision d WHERE d.at >= $1`,
  approval: `SELECT x.source_id, x.at AS occurred_at, x.at AS finished_at,
      jsonb_strip_nulls(jsonb_build_object('approval', x.approval, 'operation', x.operation)) AS dims, x.decision AS state,
      NULL::text AS outcome, extract(epoch FROM x.at - x.asked)::numeric AS duration_seconds, ${none}
    FROM (
      SELECT 'operation-' || a.seq AS source_id, a.created_at AS at, o.created_at AS asked, 'external_action' AS approval, o.operation, a.decision
        FROM app.operation_approval a JOIN app.operation o ON o.tenant_id = a.tenant_id AND o.id = a.operation_id
      UNION ALL
      SELECT 'send-' || a.seq, a.created_at, s.created_at, 'reply_send', s.kind, a.decision
        FROM app.approval a JOIN app.action s ON s.tenant_id = a.tenant_id AND s.id = a.action_id
      UNION ALL
      SELECT 'workflow-' || a.seq, a.created_at,
        (SELECT max(h.at) FROM app.workflow_history h WHERE h.tenant_id = a.tenant_id AND h.run_id = a.run_id AND h.step = a.step
           AND h.state = 'waiting_approval' AND h.at <= a.created_at), 'workflow_step', NULL, a.decision
        FROM app.workflow_approval a
    ) x WHERE x.at >= $1`,
  workflow_step: `SELECT h.seq::text AS source_id, h.at AS occurred_at,
      lead(h.at) OVER (PARTITION BY h.run_id ORDER BY h.seq) AS finished_at,
      jsonb_build_object('workflow', w.name, 'step', h.step::text, 'state', h.state) AS dims, h.state, h.code AS outcome,
      extract(epoch FROM lead(h.at) OVER (PARTITION BY h.run_id ORDER BY h.seq) - h.at)::numeric AS duration_seconds, ${none}
    FROM app.workflow_history h JOIN app.workflow_run w ON w.tenant_id = h.tenant_id AND w.id = h.run_id
    WHERE w.created_at >= $1 OR w.finished_at >= $1 OR w.finished_at IS NULL`,
  evaluation: `SELECT r.id::text AS source_id, r.created_at AS occurred_at, r.finished_at, jsonb_build_object('dataset', r.dataset) AS dims,
      r.status AS state, r.outcome_code AS outcome, extract(epoch FROM r.finished_at - r.created_at)::numeric AS duration_seconds,
      NULL::numeric AS response_seconds, '{}'::text[] AS flags, r.spent_micros AS amount_micros, NULL::bigint AS tokens,
      (p.report -> 'totals' ->> 'passed')::numeric AS quantity,
      (p.report -> 'totals' ->> 'passed')::numeric + (p.report -> 'totals' ->> 'failed')::numeric AS quantity_of
    FROM app.eval_run r
    LEFT JOIN LATERAL (SELECT e.report FROM app.eval_report e WHERE e.tenant_id = r.tenant_id AND e.run_id = r.id ORDER BY e.at DESC LIMIT 1) p ON true
    WHERE r.created_at >= $1 OR r.finished_at >= $1 OR r.finished_at IS NULL`,
  // today's standing, one pair of rows per queue; earlier days are kept as they were seen
  workload: `SELECT to_char(now(), 'YYYY-MM-DD') || ':' || coalesce(c.queue_id::text, 'none') || ':' || k.state AS source_id,
      date_trunc('day', now()) AS occurred_at, NULL::timestamptz AS finished_at,
      jsonb_strip_nulls(jsonb_build_object('queue', max(q.name))) AS dims, k.state, NULL::text AS outcome,
      NULL::numeric AS duration_seconds, ${none},
      count(*) FILTER (WHERE (c.assigned_to IS NULL) = (k.state = 'unassigned'))::numeric AS quantity,
      CASE WHEN k.state = 'unassigned' THEN 1 ELSE count(DISTINCT c.assigned_to) END::numeric AS quantity_of
    FROM app.support_case c CROSS JOIN (VALUES ('assigned'), ('unassigned')) AS k (state)
    LEFT JOIN app.support_queue q ON q.tenant_id = c.tenant_id AND q.id = c.queue_id
    WHERE c.state NOT IN ('resolved', 'closed', 'cancelled') AND now() >= $1
    GROUP BY c.queue_id, k.state`,
  assignment: `SELECT h.seq::text AS source_id, h.at AS occurred_at, h.at AS finished_at,
      jsonb_strip_nulls(jsonb_build_object('queue', q.name)) AS dims, 'assignment' AS state, NULL::text AS outcome,
      NULL::numeric AS duration_seconds, NULL::numeric AS response_seconds,
      CASE WHEN h.detail ->> 'from' IS NULL THEN '{}'::text[] ELSE ARRAY['reassigned'] END AS flags,
      NULL::bigint AS amount_micros, NULL::bigint AS tokens
    FROM app.case_history h JOIN app.support_case c ON c.tenant_id = h.tenant_id AND c.id = h.case_id
    LEFT JOIN app.support_queue q ON q.tenant_id = c.tenant_id AND q.id = c.queue_id
    WHERE h.kind = 'assignment' AND h.at >= $1`,
};

/** Seen once and kept as seen: a later pass cannot rebuild yesterday's standing, so it neither removes nor reconciles it. */
const SNAPSHOTS: readonly Kind[] = ["workload"];

/** Things that are true of the facts and that a reader of a measure should know. Counts, over the kept period. */
const QUALITY = `SELECT
    count(*) FILTER (WHERE finished_at < occurred_at)::int AS "finishedBeforeStarted",
    count(*) FILTER (WHERE kind = 'case' AND outcome = 'unverified')::int AS "resolvedWithoutEvidence",
    count(*) FILTER (WHERE kind = 'action' AND outcome IN ('unknown', 'pending_verification') AND occurred_at < now() - interval '1 day')::int AS "unsettledOverADay",
    count(*) FILTER (WHERE 'unpriced' = ANY (flags))::int AS "callsWithoutPrice",
    count(*) FILTER (WHERE 'cost_estimated' = ANY (flags))::int AS "callsWithEstimatedCost"
  FROM app.analytics_fact WHERE kind = $1`;

const COLUMNS = "source_id, occurred_at, finished_at, dims, state, outcome, duration_seconds, response_seconds, flags, amount_micros, tokens";

/** One source, in the caller's transaction. */
export async function projectSource(tx: Tx, kind: Kind, days: number) {
  const since = new Date(Date.now() - days * 86_400_000);
  const select = SOURCES[kind];
  await tx.query(
    `WITH s AS (${select})
     INSERT INTO app.analytics_fact (tenant_id, kind, ${COLUMNS}, quantity, quantity_of, transform_version)
     SELECT app.current_tenant(), $2, ${COLUMNS}, (to_jsonb(s) ->> 'quantity')::numeric, (to_jsonb(s) ->> 'quantity_of')::numeric, $3
     FROM s WHERE occurred_at >= now() - make_interval(days => $4)
     ON CONFLICT (tenant_id, kind, source_id) DO UPDATE SET occurred_at = excluded.occurred_at, finished_at = excluded.finished_at,
       dims = excluded.dims, state = excluded.state, outcome = excluded.outcome, duration_seconds = excluded.duration_seconds,
       response_seconds = excluded.response_seconds, flags = excluded.flags, amount_micros = excluded.amount_micros,
       tokens = excluded.tokens, quantity = excluded.quantity, quantity_of = excluded.quantity_of,
       transform_version = excluded.transform_version, projected_at = now()
     WHERE (analytics_fact.state, analytics_fact.outcome, analytics_fact.dims, analytics_fact.flags, analytics_fact.finished_at,
            analytics_fact.response_seconds, analytics_fact.amount_micros, analytics_fact.quantity, analytics_fact.quantity_of,
            analytics_fact.transform_version)
       IS DISTINCT FROM (excluded.state, excluded.outcome, excluded.dims, excluded.flags, excluded.finished_at,
            excluded.response_seconds, excluded.amount_micros, excluded.quantity, excluded.quantity_of, excluded.transform_version)`,
    [since, kind, TRANSFORM_VERSION, KEPT_DAYS]);
  const snapshot = SNAPSHOTS.includes(kind);
  // what the source no longer holds is no longer counted
  // A snapshot only ever corrects today: a queue that has since emptied loses its row, earlier days stay as seen.
  await tx.query(
    `WITH s AS (${select}) DELETE FROM app.analytics_fact f WHERE f.kind = $2
       AND f.occurred_at >= ${snapshot ? "greatest($1::timestamptz, date_trunc('day', now()))" : "$1"}
       AND NOT EXISTS (SELECT 1 FROM s WHERE s.source_id = f.source_id)`, [since, kind]);
  // reconciliation: the same period, counted at the source and here
  const counts = snapshot ? { source: 0, facts: 0 } : rows<{ source: number; facts: number }>(await tx.query(
    `WITH s AS (${select}) SELECT (SELECT count(*)::int FROM s WHERE occurred_at >= $1) AS source,
       (SELECT count(*)::int FROM app.analytics_fact WHERE kind = $2 AND occurred_at >= $1) AS facts`, [since, kind]))[0] as
    { source: number; facts: number };
  const quality = rows<Record<string, number>>(await tx.query(QUALITY, [kind]))[0]!;
  await tx.query(
    `INSERT INTO app.analytics_source_state (tenant_id, kind, projected_at, attempted_at, status, source_rows, fact_rows, error, quality)
     VALUES (app.current_tenant(), $1, now(), now(), $2, $3, $4, NULL, $5)
     ON CONFLICT (tenant_id, kind) DO UPDATE SET projected_at = now(), attempted_at = now(), status = excluded.status,
       source_rows = excluded.source_rows, fact_rows = excluded.fact_rows, error = NULL, quality = excluded.quality`,
    [kind, counts.source === counts.facts ? "ok" : "discrepancy", counts.source, counts.facts, JSON.stringify(quality)]);
}

/** Records that a pass failed. The last good facts stay, and are shown as old. */
export async function projectionFailed(tx: Tx, kind: Kind, code: string) {
  await tx.query(
    `INSERT INTO app.analytics_source_state (tenant_id, kind, attempted_at, status, error)
     VALUES (app.current_tenant(), $1, now(), 'failed', $2)
     ON CONFLICT (tenant_id, kind) DO UPDATE SET attempted_at = now(), status = 'failed', error = excluded.error`,
    [kind, code.slice(0, 20)]);
}

/** Workspaces with measurement on, and for each the sources due: never read, or not tried for `everyMinutes`. */
export async function dueProjections(maintenance: Tx, everyMinutes = 10) {
  return rows<{ tenant: string; kind: Kind; first: boolean }>(await maintenance.query(
    `SELECT e.tenant_id AS tenant, k AS kind, s.kind IS NULL AS first
     FROM app.analytics_setting e CROSS JOIN unnest($1::text[]) AS k
     LEFT JOIN app.analytics_source_state s ON s.tenant_id = e.tenant_id AND s.kind = k
     WHERE e.enabled AND (s.attempted_at IS NULL OR s.attempted_at < now() - make_interval(mins => $2))
     ORDER BY s.attempted_at NULLS FIRST LIMIT 200`, [Object.keys(SOURCES), everyMinutes]));
}

/** For the worker's gauges: how many sources, across workspaces, last failed or did not reconcile. */
export async function analyticsStats(maintenance: Tx) {
  return rows<{ status: string; n: number }>(await maintenance.query(
    "SELECT status, count(*)::int AS n FROM app.analytics_source_state GROUP BY status"));
}

export async function purgeFacts(maintenance: Tx): Promise<number> {
  const done = await maintenance.query(`DELETE FROM app.analytics_fact WHERE occurred_at < now() - make_interval(days => ${KEPT_DAYS})`);
  return (done as { rowCount?: number }).rowCount ?? 0;
}
