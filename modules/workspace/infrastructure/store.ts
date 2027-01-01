// Reads that bring together what other modules own, and the little the workspace owns itself. Nothing here changes a case:
// that goes through the support module. Row security applies to every read, so each person's figures are over what they may see.
import { DEFINITIONS } from "../domain/metrics.ts";
import { fromRecords, type CaseFacts } from "../domain/assist.ts";

export type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
const all = async <T = Record<string, unknown>>(tx: Tx, text: string, params: unknown[] = []) =>
  ((await tx.query(text, params)) as { rows: T[] }).rows;
const one = async <T = Record<string, unknown>>(tx: Tx, text: string, params: unknown[] = []) => (await all<T>(tx, text, params))[0];
const need = (tx: Tx, permission: string) => tx.query("SELECT app.require($1)", [permission]);

const OPEN = "c.state NOT IN ('resolved', 'closed', 'cancelled')";
const BRIEF = `c.id, c.reference, c.subject, c.state, c.priority, c.resolution_due AS "resolutionDue",
  c.assigned_to AS "assignedTo", c.version`;

/** Who is signed in and what may be offered to them. Hiding a button is a convenience; the database is what refuses. */
export async function me(tx: Tx) {
  return one(tx, `SELECT app.current_principal() AS "principalId",
    app.authz_holds(app.current_principal(), 'support.read') AS read, app.authz_holds(app.current_principal(), 'support.work') AS work,
    app.authz_holds(app.current_principal(), 'support.manage') AS manage,
    app.authz_holds(app.current_principal(), 'support.review') AS review,
    app.authz_holds(app.current_principal(), 'support.configure') AS configure,
    app.authz_holds(app.current_principal(), 'action.approve') AS approve`);
}

export async function home(tx: Tx) {
  await need(tx, "support.read");
  const mine = `${OPEN} AND c.assigned_to = app.current_principal()`;
  const list = (where: string) => all(tx, `SELECT ${BRIEF} FROM app.support_case c WHERE ${where}
    ORDER BY c.priority, c.resolution_due NULLS LAST, c.created_at LIMIT 20`);
  return {
    counts: await one(tx, `SELECT count(*)::int AS assigned,
        count(*) FILTER (WHERE c.warned_at IS NOT NULL OR c.resolution_breached_at IS NOT NULL OR c.response_breached_at IS NOT NULL)::int AS "atRisk",
        count(*) FILTER (WHERE c.state = 'waiting_customer')::int AS "waitingCustomer",
        count(*) FILTER (WHERE c.state IN ('waiting_internal', 'waiting_external'))::int AS "waitingOther"
      FROM app.support_case c WHERE ${mine}`),
    urgent: await list(`${mine} AND (c.priority = 1 OR c.warned_at IS NOT NULL OR c.resolution_breached_at IS NOT NULL
      OR c.response_breached_at IS NOT NULL OR (c.first_responded_at IS NULL AND c.state <> 'waiting_customer'))`),
    escalated: await list(`${mine} AND EXISTS (SELECT 1 FROM app.case_escalation e WHERE e.tenant_id = c.tenant_id AND e.case_id = c.id
      AND e.state IN ('triggered', 'acknowledged'))`),
    requests: await all(tx, `SELECT r.id, r.case_id AS "caseId", c.reference, c.version, r.kind, r.detail, r.state, r.due_at AS "dueAt",
        r.created_by AS "from" FROM app.case_request r
      JOIN app.support_case c ON c.tenant_id = r.tenant_id AND c.id = r.case_id
      WHERE r.assignee = app.current_principal() AND r.state IN ('open', 'accepted') AND r.kind <> 'handover'
         OR r.assignee = app.current_principal() AND r.state = 'open' ORDER BY r.created_at LIMIT 50`),
    // offered only to someone who may approve; approving itself happens on the Actions screen, under its own rules
    approvals: await all(tx, `SELECT x.case_id AS "caseId", c.reference, o.operation, o.created_at AS "createdAt"
      FROM app.case_operation x JOIN app.operation o ON o.tenant_id = x.tenant_id AND o.id = x.operation_id
      JOIN app.support_case c ON c.tenant_id = x.tenant_id AND c.id = x.case_id
      WHERE o.state = 'awaiting_approval' AND o.requested_by <> app.current_principal()
        AND app.authz_holds(app.current_principal(), 'action.approve') ORDER BY o.created_at LIMIT 20`),
    reviews: await all(tx, `SELECT v.id, v.case_id AS "caseId", c.reference, v.accuracy, v.process, v.tone, v.coaching, v.reviewer
      FROM app.case_review v JOIN app.support_case c ON c.tenant_id = v.tenant_id AND c.id = v.case_id
      WHERE v.reviewed = app.current_principal() AND v.state = 'shared' ORDER BY v.shared_at LIMIT 20`),
    notifications: await notifications(tx),
    availability: await one(tx, `SELECT count(*)::int AS queues, coalesce(bool_and(available), true) AS available
      FROM app.support_queue_member WHERE principal_id = app.current_principal()`),
  };
}

/** Muting hides a kind from the list; it does not stop it being recorded, and escalations and breaches cannot be muted. */
export function notifications(tx: Tx) {
  return all(tx, `SELECT n.id, n.case_id AS "caseId", c.reference, n.kind, n.at, n.read_at AS "readAt" FROM app.case_notification n
    JOIN app.support_case c ON c.tenant_id = n.tenant_id AND c.id = n.case_id
    WHERE n.principal_id = app.current_principal() AND n.dismissed_at IS NULL AND n.at > now() - interval '30 days'
      AND NOT n.kind = ANY (coalesce((SELECT p.muted FROM app.workspace_preference p
            WHERE p.principal_id = app.current_principal()), '{}'))
    ORDER BY (n.read_at IS NOT NULL), n.at DESC LIMIT 50`);
}

/** A cheap answer to "has anything changed": the browser asks often and reloads only when this differs. */
export async function changes(tx: Tx, caseId: string | null) {
  await need(tx, "support.read");
  return one(tx, `SELECT
    md5(coalesce((SELECT string_agg(c.id::text || c.version || c.last_activity_at, ',' ORDER BY c.id) FROM app.support_case c
          WHERE c.assigned_to = app.current_principal() AND ${OPEN}), '')
      || coalesce((SELECT max(n.at)::text || count(*) FILTER (WHERE n.read_at IS NULL) FROM app.case_notification n
          WHERE n.principal_id = app.current_principal() AND n.dismissed_at IS NULL), '')) AS mine,
    CASE WHEN $1::uuid IS NULL THEN NULL ELSE (SELECT coalesce(max(h.seq), 0)::text FROM app.case_history h WHERE h.case_id = $1) END AS "case",
    (SELECT at FROM app.support_sweep) AS "sweptAt", now() AS at`, [caseId]);
}

export async function assist(tx: Tx, caseId: string) {
  await need(tx, "support.work");
  const settings = await getSettings(tx);
  if (!settings.assistEnabled) return { enabled: false };
  const facts = await one<CaseFacts & { senderSha: string | null; connectionId: string | null }>(tx,
    `SELECT c.state, c.priority, c.risk_flags AS "riskFlags", c.category_id AS "categoryId", c.customer_id AS "customerId",
       c.assigned_to AS "assignedTo", c.first_responded_at AS "firstRespondedAt", c.language, c.reopen_count AS "reopenCount",
       c.sender_sha256 AS "senderSha", c.connection_id AS "connectionId",
       CASE WHEN c.resolution_breached_at IS NOT NULL OR c.response_breached_at IS NOT NULL THEN 'breached' ELSE 'other' END AS "slaState",
       (SELECT count(*)::int FROM app.case_escalation e WHERE e.case_id = c.id AND e.state IN ('triggered', 'acknowledged')) AS "openEscalations",
       coalesce((SELECT support.unmet(r.tenant_id, r.id, 'close') FROM app.case_resolution r
          WHERE r.case_id = c.id AND r.state IN ('proposed', 'accepted')), '{}') AS unmet,
       (SELECT count(*)::int FROM app.case_operation x JOIN app.operation o ON o.tenant_id = x.tenant_id AND o.id = x.operation_id
          WHERE x.case_id = c.id AND o.state IN ('awaiting_approval', 'approved', 'executing', 'retrying')) AS "pendingActions",
       (SELECT count(*)::int FROM app.case_operation x JOIN app.operation o ON o.tenant_id = x.tenant_id AND o.id = x.operation_id
          WHERE x.case_id = c.id AND o.state = 'unknown') AS "unknownActions"
     FROM app.support_case c WHERE c.id = $1`, [caseId]);
  if (!facts) throw new Error("no such case");
  return {
    enabled: true,
    suggestions: fromRecords(facts),
    // the same customer, or the same sender on the same connection; a suggestion to look, not a finding that they belong together
    related: await all(tx, `SELECT c.id, c.reference, c.subject, c.state,
        CASE WHEN c.customer_id = $2 THEN 'same customer' ELSE 'same sender' END AS why
      FROM app.support_case c WHERE c.id <> $1 AND (c.customer_id = $2 OR (c.connection_id = $3 AND c.sender_sha256 = $4))
      ORDER BY c.last_activity_at DESC LIMIT 10`, [caseId, facts.customerId, facts.connectionId, facts.senderSha]),
    // what a model proposed about this case's messages, still awaiting a person
    proposals: await all(tx, `SELECT p.id, p.kind, p.payload, p.risk, p.risk_reasons AS "riskReasons", p.receipt_id AS "receiptId",
        p.created_at AS "createdAt", p.state FROM app.case_interaction i
      JOIN app.ai_proposal p ON p.tenant_id = i.tenant_id AND p.receipt_id = i.receipt_id
      WHERE i.case_id = $1 AND p.payload IS NOT NULL AND app.authz_holds(app.current_principal(), 'ai.read')
      ORDER BY p.created_at DESC LIMIT 10`, [caseId]),
    latestReceiptId: (await one<{ receiptId: string }>(tx, `SELECT i.receipt_id AS "receiptId" FROM app.case_interaction i
      JOIN app.inbound_receipt r ON r.tenant_id = i.tenant_id AND r.id = i.receipt_id WHERE i.case_id = $1
      ORDER BY r.received_at DESC LIMIT 1`, [caseId]))?.receiptId ?? null,
  };
}

/** A handover summary put together from the records. Nothing in it is inferred. */
export async function handoverSummary(tx: Tx, caseId: string) {
  await need(tx, "support.read");
  const c = await one<{ reference: string; subject: string | null; state: string; priority: number; riskFlags: string[] }>(tx,
    `SELECT reference, subject, state, priority, risk_flags AS "riskFlags" FROM app.support_case WHERE id = $1`, [caseId]);
  if (!c) throw new Error("no such case");
  const actions = await all<{ operation: string; state: string }>(tx, `SELECT o.operation, o.state FROM app.case_operation x
    JOIN app.operation o ON o.tenant_id = x.tenant_id AND o.id = x.operation_id WHERE x.case_id = $1 ORDER BY o.created_at`, [caseId]);
  const n = await one<{ messages: number; last: Date | null }>(tx, `SELECT count(*)::int AS messages, max(at) AS last
    FROM app.case_interaction WHERE case_id = $1`, [caseId]);
  return { text: [
    `${c.reference}: ${c.subject ?? "(no subject)"}. ${c.state.replaceAll("_", " ")}, priority ${c.priority}.`,
    c.riskFlags.length ? `Risk: ${c.riskFlags.join(", ")}.` : "",
    `${n!.messages} customer message(s)${n!.last ? `, the latest attached ${new Date(n!.last).toISOString()}` : ""}.`,
    actions.length ? `Actions: ${actions.map((a) => `${a.operation} ${a.state}`).join("; ")}.` : "No actions.",
    "Outstanding: ",
  ].filter(Boolean).join("\n") };
}

export async function feedback(tx: Tx, f: { caseId: string; subjectKind: string; subjectId: string | null; verdict: string; reason: string | null }) {
  await tx.query(`INSERT INTO app.assist_feedback (tenant_id, case_id, subject_kind, subject_id, verdict, reason, by)
    VALUES (app.current_tenant(), $1, $2, $3, $4, $5, app.current_principal())`,
    [f.caseId, f.subjectKind, f.subjectId, f.verdict, f.reason]);
}

// ---- people, preferences, settings -------------------------------------------------------------------------------------
export const people = (tx: Tx) => all(tx, `SELECT p.principal_id AS "principalId", p.display_name AS name FROM app.workspace_person p
  ORDER BY p.display_name LIMIT 1000`);
export async function setName(tx: Tx, name: string) {
  await tx.query(`INSERT INTO app.workspace_person (tenant_id, principal_id, display_name)
    VALUES (app.current_tenant(), app.current_principal(), $1)
    ON CONFLICT (tenant_id, principal_id) DO UPDATE SET display_name = excluded.display_name`, [name]);
}

export async function getPreference(tx: Tx) {
  return (await one(tx, `SELECT muted, refresh_seconds AS "refreshSeconds", saved_views AS "savedViews" FROM app.workspace_preference
    WHERE principal_id = app.current_principal()`)) ?? { muted: [], refreshSeconds: 30, savedViews: [] };
}
export async function savePreference(tx: Tx, p: { muted: string[]; refreshSeconds: number; savedViews: unknown[] }) {
  await tx.query(`INSERT INTO app.workspace_preference (tenant_id, principal_id, muted, refresh_seconds, saved_views)
    VALUES (app.current_tenant(), app.current_principal(), $1, $2, $3)
    ON CONFLICT (tenant_id, principal_id) DO UPDATE SET muted = excluded.muted, refresh_seconds = excluded.refresh_seconds,
      saved_views = excluded.saved_views`, [p.muted, p.refreshSeconds, JSON.stringify(p.savedViews)]);
}

export interface Settings { assistEnabled: boolean; staleHours: number; unassignedAlert: number; approvalAgeHours: number }
export async function getSettings(tx: Tx): Promise<Settings> {
  return (await one<Settings>(tx, `SELECT assist_enabled AS "assistEnabled", stale_hours AS "staleHours",
    unassigned_alert AS "unassignedAlert", approval_age_hours AS "approvalAgeHours" FROM app.workspace_settings`))
    ?? { assistEnabled: true, staleHours: 24, unassignedAlert: 10, approvalAgeHours: 4 };
}
export async function saveSettings(tx: Tx, s: Settings) {
  await tx.query(`INSERT INTO app.workspace_settings (tenant_id, assist_enabled, stale_hours, unassigned_alert, approval_age_hours)
    VALUES (app.current_tenant(), $1, $2, $3, $4) ON CONFLICT (tenant_id) DO UPDATE SET assist_enabled = excluded.assist_enabled,
      stale_hours = excluded.stale_hours, unassigned_alert = excluded.unassigned_alert, approval_age_hours = excluded.approval_age_hours`,
    [s.assistEnabled, s.staleHours, s.unassignedAlert, s.approvalAgeHours]);
}

// ---- supervision -------------------------------------------------------------------------------------------------------
/** Available means the person says so in a queue, not that they are signed in. */
export async function team(tx: Tx) {
  await need(tx, "support.manage");
  return {
    people: await all(tx, `WITH members AS (SELECT principal_id, bool_or(available) AS available, count(*)::int AS queues
          FROM app.support_queue_member GROUP BY principal_id)
      SELECT m.principal_id AS "principalId", m.available, m.queues,
        count(c.id)::int AS open,
        count(c.id) FILTER (WHERE c.priority <= 2)::int AS urgent,
        count(c.id) FILTER (WHERE c.warned_at IS NOT NULL OR c.resolution_breached_at IS NOT NULL OR c.response_breached_at IS NOT NULL)::int AS "atRisk",
        count(c.id) FILTER (WHERE c.state LIKE 'waiting%')::int AS waiting
      FROM members m LEFT JOIN app.support_case c ON c.assigned_to = m.principal_id AND ${OPEN}
      GROUP BY m.principal_id, m.available, m.queues ORDER BY open DESC LIMIT 200`),
    queues: await all(tx, `SELECT q.id, q.name, count(c.id)::int AS open,
        count(c.id) FILTER (WHERE c.assigned_to IS NULL)::int AS unassigned,
        count(c.id) FILTER (WHERE c.priority = 1)::int AS p1, count(c.id) FILTER (WHERE c.priority = 2)::int AS p2,
        count(c.id) FILTER (WHERE c.resolution_breached_at IS NOT NULL OR c.response_breached_at IS NOT NULL)::int AS breached,
        (extract(epoch FROM now() - min(c.created_at)) / 3600)::int AS "oldestHours",
        (SELECT count(*)::int FROM app.support_queue_member m WHERE m.queue_id = q.id AND m.available) AS "availableMembers"
      FROM app.support_queue q LEFT JOIN app.support_case c ON c.queue_id = q.id AND ${OPEN}
      WHERE q.active GROUP BY q.tenant_id, q.id, q.name ORDER BY q.name`),
    escalations: await all(tx, `SELECT e.id, e.case_id AS "caseId", c.reference, c.priority, c.assigned_to AS "assignedTo",
        e.trigger_code AS "trigger", e.state, e.raised_at AS "raisedAt", c.resolution_due AS "resolutionDue"
      FROM app.case_escalation e JOIN app.support_case c ON c.tenant_id = e.tenant_id AND c.id = e.case_id
      WHERE e.state IN ('triggered', 'acknowledged') ORDER BY c.priority, e.raised_at LIMIT 100`),
    stale: await all(tx, `SELECT ${BRIEF}, c.last_activity_at AS "lastActivityAt" FROM app.support_case c WHERE ${OPEN}
      AND c.last_activity_at < now() - make_interval(hours => $1) ORDER BY c.last_activity_at LIMIT 50`,
      [(await getSettings(tx)).staleHours]),
  };
}

/** What a bulk reassignment would touch. Applying it names these ids and versions, so nothing else can slip in. */
export async function casesOf(tx: Tx, principalId: string) {
  await need(tx, "support.manage");
  return all(tx, `SELECT ${BRIEF} FROM app.support_case c WHERE ${OPEN} AND c.assigned_to = $1
    ORDER BY c.priority, c.created_at LIMIT 50`, [principalId]);
}

export async function commandCentre(tx: Tx, days: number) {
  await need(tx, "support.manage");
  const settings = await getSettings(tx);
  const since = "now() - make_interval(days => $1)";
  const v = await one<Record<string, number | null>>(tx, `WITH c AS (SELECT * FROM app.support_case),
      o AS (SELECT * FROM c WHERE state NOT IN ('resolved', 'closed', 'cancelled')),
      p AS (SELECT * FROM c WHERE created_at > ${since}),
      a AS (SELECT op.* FROM app.case_operation x JOIN app.operation op ON op.tenant_id = x.tenant_id AND op.id = x.operation_id)
    SELECT
      (SELECT count(*)::int FROM o) AS open,
      (SELECT count(*)::int FROM o WHERE assigned_to IS NULL) AS unassigned,
      (SELECT count(*)::int FROM o WHERE last_activity_at < now() - make_interval(hours => $2)) AS stale,
      (SELECT count(*)::int FROM o WHERE warned_at IS NOT NULL AND resolution_breached_at IS NULL) AS warning,
      (SELECT count(*)::int FROM o WHERE resolution_breached_at IS NOT NULL OR response_breached_at IS NOT NULL) AS breached,
      (SELECT count(*)::int FROM o WHERE state = 'waiting_customer') AS waiting_customer,
      (SELECT count(*)::int FROM o WHERE state = 'waiting_internal') AS waiting_internal,
      (SELECT count(*)::int FROM o WHERE state = 'waiting_external') AS waiting_external,
      (SELECT count(*)::int FROM app.case_escalation WHERE state IN ('triggered', 'acknowledged')) AS escalations,
      (SELECT count(*)::int FROM a WHERE state = 'awaiting_approval') AS approvals_waiting,
      (SELECT count(*)::int FROM a WHERE state = 'unknown') AS actions_unknown,
      (SELECT count(*)::int FROM a WHERE state = 'failed' AND created_at > ${since}) AS actions_failed,
      (SELECT count(*)::int FROM p) AS created,
      (SELECT count(*)::int FROM app.case_interaction i JOIN app.inbound_receipt r ON r.tenant_id = i.tenant_id AND r.id = i.receipt_id
         WHERE r.received_at > ${since}) AS messages_in,
      (SELECT (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM first_responded_at - created_at) / 60))::int FROM p) AS first_response,
      (SELECT (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM resolved_at - created_at) / 60))::int FROM p) AS resolution,
      (SELECT (100 * count(*) FILTER (WHERE reopen_count > 0) / nullif(count(*), 0))::int FROM p
         WHERE resolved_at IS NOT NULL OR reopen_count > 0) AS reopen_rate,
      (SELECT (100 * count(*) FILTER (WHERE verdict = 'useful') / nullif(count(*), 0))::int FROM app.assist_feedback
         WHERE at > ${since}) AS assist_useful`, [days, settings.staleHours]);
  const extra = await one<{ sweptAt: Date | null; setAside: number; oldApprovals: number }>(tx, `SELECT
      (SELECT at FROM app.support_sweep) AS "sweptAt",
      (SELECT count(*)::int FROM app.intake_failure WHERE attempts >= 5) AS "setAside",
      (SELECT count(*)::int FROM app.case_operation x JOIN app.operation op ON op.tenant_id = x.tenant_id AND op.id = x.operation_id
         WHERE op.state = 'awaiting_approval' AND op.created_at < now() - make_interval(hours => $1)) AS "oldApprovals"`,
    [settings.approvalAgeHours]);
  const figures = DEFINITIONS.map((d) => ({ ...d, value: v![d.code] ?? null })); // null is shown as not measured, never as zero

  // Observations by fixed rules. They suggest where to look and change nothing.
  const attention: string[] = [];
  if ((v!.unassigned ?? 0) >= settings.unassignedAlert) attention.push(`${v!.unassigned} cases have no owner.`);
  if ((v!.breached ?? 0) > 0) attention.push(`${v!.breached} open cases are past a service-level target.`);
  if (extra!.oldApprovals > 0) attention.push(`${extra!.oldApprovals} actions have waited more than ${settings.approvalAgeHours} hours for approval.`);
  if ((v!.actions_unknown ?? 0) > 0) attention.push(`${v!.actions_unknown} actions have an unknown outcome and need checking.`);
  if (extra!.setAside > 0) attention.push(`${extra!.setAside} customer messages could not be turned into cases.`);
  const stale = !extra!.sweptAt || Date.now() - new Date(extra!.sweptAt).getTime() > 5 * 60_000;
  if (stale) attention.push("Service levels have not been checked in the last five minutes. Warning and breach figures may be behind.");

  return {
    days, asOf: new Date().toISOString(), sweptAt: extra!.sweptAt, figures, attention,
    channels: await all(tx, `SELECT coalesce(n.channel, 'opened by an agent') AS channel, count(*)::int AS cases FROM app.support_case c
      LEFT JOIN app.inbound_connection n ON n.tenant_id = c.tenant_id AND n.id = c.connection_id
      WHERE c.created_at > ${since} GROUP BY 1 ORDER BY 2 DESC`, [days]),
    daily: await all(tx, `SELECT created_at::date::text AS day, count(*)::int AS opened,
      count(*) FILTER (WHERE resolved_at IS NOT NULL)::int AS "sinceResolved" FROM app.support_case c
      WHERE c.created_at > ${since} GROUP BY 1 ORDER BY 1`, [days]),
  };
}

// ---- quality review ----------------------------------------------------------------------------------------------------
export async function reviews(tx: Tx) {
  return all(tx, `SELECT v.id, v.case_id AS "caseId", c.reference, v.reviewed, v.reviewer, v.accuracy, v.process, v.tone, v.coaching,
      v.state, v.response, v.created_at AS "createdAt" FROM app.case_review v
    JOIN app.support_case c ON c.tenant_id = v.tenant_id AND c.id = v.case_id ORDER BY v.created_at DESC LIMIT 100`);
}
export async function writeReview(tx: Tx, r: { caseId: string; reviewed: string; accuracy: string; process: string; tone: string; coaching: string }) {
  return one(tx, `INSERT INTO app.case_review (tenant_id, case_id, reviewed, reviewer, accuracy, process, tone, coaching)
    VALUES (app.current_tenant(), $1, $2, app.current_principal(), $3, $4, $5, $6) RETURNING id`,
    [r.caseId, r.reviewed, r.accuracy, r.process, r.tone, r.coaching]);
}
export async function moveReview(tx: Tx, id: string, state: "shared" | "acknowledged", response: string | null) {
  const done = await one(tx, "UPDATE app.case_review SET state = $2, response = coalesce($3, response) WHERE id = $1 RETURNING id",
    [id, state, response]);
  if (!done) throw new Error("no such review");
}
