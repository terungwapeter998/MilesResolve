// Support cases. Every rule (who, which transition, service levels, closure) is a database guard; these statements only ask.
// An update names the version it saw, so that work done on a stale view is refused and not silently overwritten.
export type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;
const one = async <T = Record<string, unknown>>(tx: Tx, text: string, params: unknown[] = []) => rows<T>(await tx.query(text, params))[0];
const all = async <T = Record<string, unknown>>(tx: Tx, text: string, params: unknown[] = []) => rows<T>(await tx.query(text, params));

export class StaleCase extends Error {
  code = "55000";
  constructor() { super("case: someone else changed it; open it again"); }
}

const LIST = `c.id, c.reference, c.state, c.subject, c.priority, c.queue_id AS "queueId", q.name AS queue,
  c.assigned_to AS "assignedTo", c.customer_id AS "customerId", c.created_at AS "createdAt", c.last_activity_at AS "lastActivityAt",
  c.first_response_due AS "firstResponseDue", c.first_responded_at AS "firstRespondedAt", c.resolution_due AS "resolutionDue",
  c.version, c.risk_flags AS "riskFlags", c.reopen_count AS "reopenCount",
  CASE WHEN c.sla IS NULL THEN 'none'
       WHEN c.resolution_breached_at IS NOT NULL OR c.response_breached_at IS NOT NULL THEN 'breached'
       WHEN c.state IN ('resolved', 'closed') THEN 'met'
       WHEN c.paused_at IS NOT NULL THEN 'paused'
       WHEN c.warned_at IS NOT NULL THEN 'warning' ELSE 'on_track' END AS "slaState"`;

export const VIEWS = ["open", "mine", "unassigned", "at_risk", "escalated", "waiting", "resolved", "reopened"] as const;
const VIEW: Record<(typeof VIEWS)[number], string> = {
  open: "c.state NOT IN ('resolved', 'closed', 'cancelled')",
  mine: "c.assigned_to = app.current_principal() AND c.state NOT IN ('resolved', 'closed', 'cancelled')",
  unassigned: "c.assigned_to IS NULL AND c.state NOT IN ('resolved', 'closed', 'cancelled')",
  at_risk: "(c.warned_at IS NOT NULL OR c.resolution_breached_at IS NOT NULL OR c.response_breached_at IS NOT NULL) AND c.state NOT IN ('resolved', 'closed', 'cancelled')",
  escalated: "EXISTS (SELECT 1 FROM app.case_escalation e WHERE e.tenant_id = c.tenant_id AND e.case_id = c.id AND e.state IN ('triggered', 'acknowledged'))",
  waiting: "c.state IN ('waiting_customer', 'waiting_internal', 'waiting_external', 'resolution_proposed')",
  resolved: "c.state IN ('resolved', 'closed')",
  reopened: "c.reopen_count > 0",
};

export interface Search { view: (typeof VIEWS)[number]; queueId?: string | null; priority?: number | null; reference?: string | null;
  customerId?: string | null; page?: number }

/** Row security decides what is seen. Most urgent first, then the one due soonest. */
export async function listCases(tx: Tx, s: Search) {
  await tx.query("SELECT app.require('support.read')");
  const found = await all(tx,
    `SELECT ${LIST} FROM app.support_case c LEFT JOIN app.support_queue q ON q.tenant_id = c.tenant_id AND q.id = c.queue_id
     WHERE ${VIEW[s.view]} AND ($1::uuid IS NULL OR c.queue_id = $1) AND ($2::smallint IS NULL OR c.priority = $2)
       AND ($3::text IS NULL OR c.reference = $3) AND ($4::uuid IS NULL OR c.customer_id = $4)
     ORDER BY c.priority, c.resolution_due NULLS LAST, c.created_at, c.id LIMIT 51 OFFSET $5`,
    [s.queueId ?? null, s.priority ?? null, s.reference ?? null, s.customerId ?? null, (s.page ?? 0) * 50]);
  return { cases: found.slice(0, 50), more: found.length > 50 };
}

export async function getCase(tx: Tx, id: string) {
  await tx.query("SELECT app.require('support.read')");
  const found = await one(tx,
    `SELECT ${LIST}, c.outcome, c.origin, c.category_id AS "categoryId", c.impact, c.urgency, c.language, c.priority_override AS "priorityOverride",
       c.remaining_minutes AS "remainingMinutes", c.resolved_at AS "resolvedAt", c.closed_at AS "closedAt"
     FROM app.support_case c LEFT JOIN app.support_queue q ON q.tenant_id = c.tenant_id AND q.id = c.queue_id WHERE c.id = $1`, [id]);
  if (!found) throw new Error("no such case");
  const [messages, actions, notes, history, escalations, resolutions, links] = [
    await all(tx, `SELECT i.receipt_id AS "receiptId", r.received_at AS "receivedAt", r.provider_message_id AS "providerMessageId", i.how
      FROM app.case_interaction i JOIN app.inbound_receipt r ON r.tenant_id = i.tenant_id AND r.id = i.receipt_id
      WHERE i.case_id = $1 ORDER BY r.received_at LIMIT 200`, [id]),
    await all(tx, `SELECT x.operation_id AS "operationId", x.kind, o.operation, o.state, o.evidence_level AS evidence, o.created_at AS "createdAt",
        CASE WHEN x.kind = 'message' THEN o.payload ->> 'message' END AS message
      FROM app.case_operation x JOIN app.operation o ON o.tenant_id = x.tenant_id AND o.id = x.operation_id
      WHERE x.case_id = $1
      UNION ALL -- approved AI drafts sent by the earlier reply path, to a message of this case
      SELECT a.id, 'ai_reply', a.kind, a.state, NULL, a.created_at, NULL FROM app.case_interaction i
        JOIN app.action a ON a.tenant_id = i.tenant_id AND a.receipt_id = i.receipt_id WHERE i.case_id = $1
      ORDER BY 6 LIMIT 200`, [id]),
    await all(tx, `SELECT id, body, restricted, author, at FROM app.case_note WHERE case_id = $1 ORDER BY at LIMIT 200`, [id]),
    await all(tx, `SELECT seq::text, kind, detail, actor, at FROM app.case_history WHERE case_id = $1 ORDER BY seq DESC LIMIT 300`, [id]),
    await all(tx, `SELECT id, trigger_code AS "trigger", state, to_queue AS "toQueue", note, raised_at AS "raisedAt"
      FROM app.case_escalation WHERE case_id = $1 ORDER BY raised_at`, [id]),
    await all(tx, `SELECT id, category, summary, state, requires, operation_id AS "operationId", informed_operation_id AS "informedOperationId",
        confirmation_receipt_id AS "confirmationReceiptId", proposed_by AS "proposedBy", decided_by AS "decidedBy",
        support.unmet(tenant_id, id, 'close') AS unmet
      FROM app.case_resolution WHERE case_id = $1 ORDER BY proposed_at`, [id]),
    await all(tx, `SELECT l.id, l.kind, l.reason, CASE WHEN l.case_id = $1 THEN l.other_case_id ELSE l.case_id END AS "otherId",
        o.reference AS other, l.case_id = $1 AS outgoing
      FROM app.case_link l JOIN app.support_case o ON o.tenant_id = l.tenant_id
        AND o.id = CASE WHEN l.case_id = $1 THEN l.other_case_id ELSE l.case_id END
      WHERE (l.case_id = $1 OR l.other_case_id = $1) AND l.removed_at IS NULL`, [id]),
  ];
  return { case: found, messages, actions, notes, history, escalations, resolutions, links };
}

export async function createCase(tx: Tx, subject: string, queueId: string | null) {
  return one<{ id: string }>(tx,
    `INSERT INTO app.support_case (tenant_id, origin, subject, queue_id, number, reference)
     VALUES (app.current_tenant(), 'agent', $1, $2, 0, '') RETURNING id`, [subject, queueId]);
}

export interface Change { subject?: string; queueId?: string | null; assignedTo?: string | null; urgency?: number; impact?: number;
  riskFlags?: string[]; priority?: number; priorityOverride?: boolean; language?: string | null; state?: string; outcome?: string }
const COLUMNS: Record<keyof Change, string> = { subject: "subject", queueId: "queue_id", assignedTo: "assigned_to", urgency: "urgency",
  impact: "impact", riskFlags: "risk_flags", priority: "priority", priorityOverride: "priority_override", language: "language",
  state: "state", outcome: "outcome" };

/** The column names come from the fixed map above, never from the caller. */
export async function changeCase(tx: Tx, id: string, version: number, change: Change) {
  const set: string[] = [], values: unknown[] = [id, version];
  for (const key of Object.keys(COLUMNS) as (keyof Change)[]) {
    if (change[key] === undefined) continue;
    values.push(change[key]);
    set.push(`${COLUMNS[key]} = $${values.length}`);
  }
  if (set.length === 0) throw new Error("no such change");
  const done = await one<{ version: number }>(tx,
    `UPDATE app.support_case SET ${set.join(", ")} WHERE id = $1 AND version = $2 RETURNING version`, values);
  if (!done) throw new StaleCase();
  return done;
}

export type Source = "customer" | "rule" | "agent" | "ai_accepted" | "external" | "correction";
/** A category brings its queue and impact. A model's suggestion counts only once a person has accepted it. */
export async function classify(tx: Tx, id: string, version: number, categoryId: string, source: Source, reason: string | null) {
  const category = await one<{ queueId: string | null; impact: number }>(tx,
    `SELECT queue_id AS "queueId", impact FROM app.support_category WHERE id = $1 AND active`, [categoryId]);
  if (!category) throw new Error("no such category");
  const done = await one<{ version: number }>(tx,
    `UPDATE app.support_case SET category_id = $3, impact = $4, queue_id = coalesce($5, queue_id),
       state = CASE WHEN state = 'new' THEN 'open' ELSE state END WHERE id = $1 AND version = $2 RETURNING version`,
    [id, version, categoryId, category.impact, category.queueId]);
  if (!done) throw new StaleCase();
  await tx.query(`INSERT INTO app.case_classification (tenant_id, case_id, category_id, source, reason, by)
    VALUES (app.current_tenant(), $1, $2, $3, $4, app.current_principal())`, [id, categoryId, source, reason]);
  return done;
}

export async function addNote(tx: Tx, caseId: string, body: string, restricted: boolean) {
  return one(tx, `INSERT INTO app.case_note (tenant_id, case_id, body, restricted, author)
    VALUES (app.current_tenant(), $1, $2, $3, app.current_principal()) RETURNING id`, [caseId, body, restricted]);
}

/** The arguments of an ordinary external action. The database checks that it answers a message of this case; approval,
 * destination and sending are those of every action. */
export async function replyArguments(tx: Tx, caseId: string, message: string) {
  const found = await one<{ reference: string; inReplyTo: string }>(tx,
    `SELECT c.reference, r.provider_message_id AS "inReplyTo" FROM app.support_case c
     JOIN app.case_interaction i ON i.tenant_id = c.tenant_id AND i.case_id = c.id
     JOIN app.inbound_receipt r ON r.tenant_id = i.tenant_id AND r.id = i.receipt_id
     WHERE c.id = $1 ORDER BY r.received_at DESC LIMIT 1`, [caseId]);
  if (!found) throw new Error("no such message to answer on this case");
  return { caseReference: found.reference, inReplyTo: found.inReplyTo, message };
}

export async function linkAction(tx: Tx, caseId: string, operationId: string) {
  await tx.query(`INSERT INTO app.case_operation (tenant_id, operation_id, case_id, kind)
    VALUES (app.current_tenant(), $2, $1, 'action')`, [caseId, operationId]);
}

export async function linkMessageToCase(tx: Tx, caseId: string, receiptId: string) {
  await tx.query(`INSERT INTO app.case_interaction (tenant_id, receipt_id, case_id, how)
    VALUES (app.current_tenant(), $2, $1, 'agent')`, [caseId, receiptId]);
}

export async function escalate(tx: Tx, caseId: string, trigger: string, note: string, toQueue: string | null) {
  return one(tx, `INSERT INTO app.case_escalation (tenant_id, case_id, trigger_code, note, to_queue)
    VALUES (app.current_tenant(), $1, $2, $3, $4) RETURNING id`, [caseId, trigger, note, toQueue]);
}
export async function moveEscalation(tx: Tx, id: string, state: "acknowledged" | "resolved" | "cancelled", note: string | null) {
  const done = await one(tx, "UPDATE app.case_escalation SET state = $2, note = coalesce($3, note) WHERE id = $1 RETURNING id", [id, state, note]);
  if (!done) throw new Error("no such escalation");
}

export async function proposeResolution(tx: Tx, caseId: string, version: number,
  r: { category: string; summary: string; operationId: string | null }) {
  await tx.query(`INSERT INTO app.case_resolution (tenant_id, case_id, category, summary, operation_id, proposed_by)
    VALUES (app.current_tenant(), $1, $2, $3, $4, app.current_principal())`, [caseId, r.category, r.summary, r.operationId]);
  return changeCase(tx, caseId, version, { state: "resolution_proposed" });
}

/** Accepting resolves the case in the same transaction, so either both happen or neither. */
export async function decideResolution(tx: Tx, resolutionId: string, version: number, accept: boolean) {
  const r = await one<{ caseId: string }>(tx,
    `UPDATE app.case_resolution SET state = $2 WHERE id = $1 AND state = 'proposed' RETURNING case_id AS "caseId"`,
    [resolutionId, accept ? "accepted" : "rejected"]);
  if (!r) throw new Error("no such proposed resolution");
  return changeCase(tx, r.caseId, version, { state: accept ? "resolved" : "in_progress" });
}

export async function attachResolutionEvidence(tx: Tx, resolutionId: string,
  e: { operationId?: string | null; informedOperationId?: string | null; confirmationReceiptId?: string | null }) {
  const done = await one(tx, `UPDATE app.case_resolution SET operation_id = coalesce($2, operation_id),
      informed_operation_id = coalesce($3, informed_operation_id), confirmation_receipt_id = coalesce($4, confirmation_receipt_id)
    WHERE id = $1 RETURNING id`, [resolutionId, e.operationId ?? null, e.informedOperationId ?? null, e.confirmationReceiptId ?? null]);
  if (!done) throw new Error("no such resolution");
}

export type LinkKind = "related" | "duplicate_of" | "child_of" | "split_from" | "merged_into" | "follow_up_of";
export async function linkCases(tx: Tx, caseId: string, otherId: string, kind: LinkKind, reason: string) {
  await tx.query(`INSERT INTO app.case_link (tenant_id, case_id, other_case_id, kind, reason)
    VALUES (app.current_tenant(), $1, $2, $3, $4)`, [caseId, otherId, kind, reason]);
}
export async function unlinkCases(tx: Tx, linkId: string) {
  const done = await one(tx, "UPDATE app.case_link SET removed_at = now() WHERE id = $1 AND removed_at IS NULL RETURNING id", [linkId]);
  if (!done) throw new Error("no such link");
}

/** A merge keeps both cases: the duplicate is cancelled and points at the one that carries on. Nothing moves or is erased. */
export async function merge(tx: Tx, caseId: string, version: number, intoId: string, reason: string) {
  await linkCases(tx, caseId, intoId, "merged_into", reason);
  return changeCase(tx, caseId, version, { state: "cancelled", outcome: "merged" });
}

/** A second problem becomes its own case, linked to the first. The messages stay with the first: one message, one case. */
export async function split(tx: Tx, caseId: string, subject: string, reason: string) {
  const source = await one<{ queueId: string | null }>(tx, `SELECT queue_id AS "queueId" FROM app.support_case WHERE id = $1`, [caseId]);
  if (!source) throw new Error("no such case");
  const made = await createCase(tx, subject, source.queueId);
  await linkCases(tx, made!.id, caseId, "split_from", reason);
  return made;
}

export async function notifications(tx: Tx) {
  return all(tx, `SELECT n.id, n.case_id AS "caseId", c.reference, n.kind, n.at FROM app.case_notification n
    JOIN app.support_case c ON c.tenant_id = n.tenant_id AND c.id = n.case_id
    WHERE n.principal_id = app.current_principal() AND n.read_at IS NULL ORDER BY n.at DESC LIMIT 50`);
}
export async function readNotification(tx: Tx, id: string) {
  await tx.query("UPDATE app.case_notification SET read_at = now() WHERE id = $1 AND principal_id = app.current_principal()", [id]);
}

/** Over cases the reader may see, created in the last N days. An average over nothing is null, not zero. */
export async function metrics(tx: Tx, days: number) {
  await tx.query("SELECT app.require('support.read')");
  const totals = await one(tx, `WITH c AS (SELECT * FROM app.support_case WHERE created_at > now() - make_interval(days => $1))
    SELECT count(*)::int AS total,
      count(*) FILTER (WHERE state NOT IN ('resolved', 'closed', 'cancelled'))::int AS open,
      count(*) FILTER (WHERE state NOT IN ('resolved', 'closed', 'cancelled') AND assigned_to IS NULL)::int AS unassigned,
      count(*) FILTER (WHERE state = 'resolved')::int AS resolved, count(*) FILTER (WHERE state = 'closed')::int AS closed,
      count(*) FILTER (WHERE reopen_count > 0)::int AS reopened,
      count(*) FILTER (WHERE response_breached_at IS NOT NULL OR resolution_breached_at IS NOT NULL)::int AS breached,
      count(*) FILTER (WHERE sla IS NULL)::int AS "withoutTarget",
      avg(extract(epoch FROM first_responded_at - created_at) / 60)::int AS "firstResponseMeanMinutes",
      (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM first_responded_at - created_at) / 60))::int AS "firstResponseMedianMinutes",
      avg(extract(epoch FROM resolved_at - created_at) / 60)::int AS "resolutionMeanMinutes",
      (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM resolved_at - created_at) / 60))::int AS "resolutionMedianMinutes",
      max(extract(epoch FROM now() - created_at) / 3600) FILTER (WHERE state NOT IN ('resolved', 'closed', 'cancelled'))::int AS "oldestOpenHours"
    FROM c`, [days]);
  const workload = await all(tx, `SELECT assigned_to AS "principalId", count(*)::int AS open FROM app.support_case
    WHERE assigned_to IS NOT NULL AND state NOT IN ('resolved', 'closed', 'cancelled') GROUP BY assigned_to ORDER BY 2 DESC LIMIT 100`);
  return { days, totals, workload };
}

/** What looks wrong. Reported for a person; nothing is corrected here. */
export async function quality(tx: Tx) {
  await tx.query("SELECT app.require('support.manage')");
  return all(tx, `
    SELECT 'classified_without_queue' AS problem, reference FROM app.support_case WHERE category_id IS NOT NULL AND queue_id IS NULL
    UNION ALL SELECT 'no_service_level', reference FROM app.support_case WHERE sla IS NULL AND state NOT IN ('resolved', 'closed', 'cancelled')
    UNION ALL SELECT 'customer_not_identified', reference FROM app.support_case WHERE customer_id IS NULL AND origin = 'message' AND state NOT IN ('closed', 'cancelled')
    UNION ALL SELECT 'owner_no_longer_eligible', reference FROM app.support_case WHERE assigned_to IS NOT NULL AND state NOT IN ('resolved', 'closed', 'cancelled')
      AND NOT app.authz_holds(assigned_to, 'support.work')
    UNION ALL SELECT 'resolved_without_resolution', c.reference FROM app.support_case c WHERE c.state IN ('resolved', 'closed')
      AND NOT EXISTS (SELECT 1 FROM app.case_resolution r WHERE r.tenant_id = c.tenant_id AND r.case_id = c.id AND r.state = 'accepted')
    UNION ALL SELECT 'intake_failed', receipt_id::text FROM app.intake_failure
    LIMIT 200`);
}

export async function retryIntake(tx: Tx, receiptId: string) {
  await tx.query("SELECT app.require('support.manage')");
  await tx.query("DELETE FROM app.intake_failure WHERE receipt_id = $1", [receiptId]);
}

// ---- setup ------------------------------------------------------------------------------------------------------------
export async function setup(tx: Tx) {
  await tx.query("SELECT app.require('support.read')");
  return {
    queues: await all(tx, `SELECT id, name, restricted, calendar_id AS "calendarId", assignment, capacity, required_skill AS "requiredSkill",
      escalation_queue_id AS "escalationQueueId", active FROM app.support_queue ORDER BY name`),
    members: await all(tx, `SELECT queue_id AS "queueId", principal_id AS "principalId", skills, available FROM app.support_queue_member`),
    categories: await all(tx, `SELECT id, code, name, queue_id AS "queueId", impact, needs_verified_action AS "needsVerifiedAction",
      needs_approval AS "needsApproval", needs_customer_informed AS "needsCustomerInformed",
      needs_customer_confirmation AS "needsCustomerConfirmation", active FROM app.support_category ORDER BY code`),
    sla: await all(tx, `SELECT priority, first_response_minutes AS "firstResponseMinutes", resolution_minutes AS "resolutionMinutes",
      warning_percent AS "warningPercent", pause_on_customer AS "pauseOnCustomer", pause_on_external AS "pauseOnExternal"
      FROM app.support_sla ORDER BY priority`),
    calendars: await all(tx, `SELECT id, name, timezone, hours, holidays::text[] AS holidays FROM app.support_calendar ORDER BY name`),
    templates: await all(tx, `SELECT id, name, language, body FROM app.support_template WHERE active ORDER BY name`),
    settings: (await one(tx, `SELECT auto_intake AS "autoIntake", reopen_days AS "reopenDays", default_queue_id AS "defaultQueueId"
      FROM app.support_settings`)) ?? null,
  };
}

export async function saveQueue(tx: Tx, q: { id: string | null; name: string; restricted: boolean; calendarId: string | null;
  assignment: "manual" | "least_loaded"; capacity: number; requiredSkill: string | null; escalationQueueId: string | null; active: boolean }) {
  const values = [q.name, q.restricted, q.calendarId, q.assignment, q.capacity, q.requiredSkill, q.escalationQueueId, q.active];
  if (q.id === null) {
    return one(tx, `INSERT INTO app.support_queue (tenant_id, name, restricted, calendar_id, assignment, capacity, required_skill,
      escalation_queue_id, active) VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`, values);
  }
  const done = await one(tx, `UPDATE app.support_queue SET name = $1, restricted = $2, calendar_id = $3, assignment = $4, capacity = $5,
    required_skill = $6, escalation_queue_id = $7, active = $8 WHERE id = $9 RETURNING id`, [...values, q.id]);
  if (!done) throw new Error("no such queue");
  return done;
}

export async function saveMember(tx: Tx, queueId: string, principalId: string, skills: string[], available: boolean) {
  await tx.query(`INSERT INTO app.support_queue_member (tenant_id, queue_id, principal_id, skills, available)
    VALUES (app.current_tenant(), $1, $2, $3, $4)
    ON CONFLICT (tenant_id, queue_id, principal_id) DO UPDATE SET skills = excluded.skills, available = excluded.available`,
    [queueId, principalId, skills, available]);
}
export async function removeMember(tx: Tx, queueId: string, principalId: string) {
  await tx.query("DELETE FROM app.support_queue_member WHERE queue_id = $1 AND principal_id = $2", [queueId, principalId]);
}

export async function saveCategory(tx: Tx, c: { code: string; name: string; queueId: string | null; impact: number;
  needsVerifiedAction: boolean; needsApproval: boolean; needsCustomerInformed: boolean; needsCustomerConfirmation: boolean; active: boolean }) {
  return one(tx, `INSERT INTO app.support_category (tenant_id, code, name, queue_id, impact, needs_verified_action, needs_approval,
      needs_customer_informed, needs_customer_confirmation, active) VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
    ON CONFLICT (tenant_id, code) DO UPDATE SET name = excluded.name, queue_id = excluded.queue_id, impact = excluded.impact,
      needs_verified_action = excluded.needs_verified_action, needs_approval = excluded.needs_approval,
      needs_customer_informed = excluded.needs_customer_informed, needs_customer_confirmation = excluded.needs_customer_confirmation,
      active = excluded.active RETURNING id`,
    [c.code, c.name, c.queueId, c.impact, c.needsVerifiedAction, c.needsApproval, c.needsCustomerInformed, c.needsCustomerConfirmation, c.active]);
}

export async function saveSla(tx: Tx, s: { priority: number; firstResponseMinutes: number; resolutionMinutes: number;
  warningPercent: number; pauseOnCustomer: boolean; pauseOnExternal: boolean }) {
  await tx.query(`INSERT INTO app.support_sla (tenant_id, priority, first_response_minutes, resolution_minutes, warning_percent,
      pause_on_customer, pause_on_external) VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6)
    ON CONFLICT (tenant_id, priority) DO UPDATE SET first_response_minutes = excluded.first_response_minutes,
      resolution_minutes = excluded.resolution_minutes, warning_percent = excluded.warning_percent,
      pause_on_customer = excluded.pause_on_customer, pause_on_external = excluded.pause_on_external`,
    [s.priority, s.firstResponseMinutes, s.resolutionMinutes, s.warningPercent, s.pauseOnCustomer, s.pauseOnExternal]);
}

export async function saveCalendar(tx: Tx, c: { name: string; timezone: string; hours: unknown; holidays: string[] }) {
  return one(tx, `INSERT INTO app.support_calendar (tenant_id, name, timezone, hours, holidays)
    VALUES (app.current_tenant(), $1, $2, $3, $4) RETURNING id`, [c.name, c.timezone, JSON.stringify(c.hours), c.holidays]);
}

export async function saveTemplate(tx: Tx, name: string, language: string, body: string) {
  return one(tx, `INSERT INTO app.support_template (tenant_id, name, language, body) VALUES (app.current_tenant(), $1, $2, $3)
    RETURNING id`, [name, language, body]);
}

export async function saveSettings(tx: Tx, autoIntake: boolean, reopenDays: number, defaultQueueId: string | null) {
  await tx.query(`INSERT INTO app.support_settings (tenant_id, auto_intake, reopen_days, default_queue_id)
    VALUES (app.current_tenant(), $1, $2, $3)
    ON CONFLICT (tenant_id) DO UPDATE SET auto_intake = excluded.auto_intake, reopen_days = excluded.reopen_days,
      default_queue_id = excluded.default_queue_id`, [autoIntake, reopenDays, defaultQueueId]);
}

// ---- the runner -------------------------------------------------------------------------------------------------------
export async function supportWorkspaces(maintenance: Tx) {
  return all<{ tenant: string }>(maintenance, `SELECT tenant_id AS tenant FROM app.support_settings WHERE auto_intake
    UNION SELECT tenant_id FROM app.support_case WHERE state NOT IN ('resolved', 'closed', 'cancelled')`);
}
export async function runIntake(tx: Tx): Promise<number> {
  return (await one<{ n: number }>(tx, "SELECT support.intake_pending(100) AS n"))!.n;
}
export async function sweepCases(tx: Tx): Promise<number> {
  return (await one<{ n: number }>(tx, "SELECT support.sweep() AS n"))!.n;
}
export async function supportStats(maintenance: Tx) {
  return all<{ metric: string; n: number }>(maintenance, `
    SELECT 'open' AS metric, count(*)::int AS n FROM app.support_case WHERE state NOT IN ('resolved', 'closed', 'cancelled')
    UNION ALL SELECT 'unassigned', count(*)::int FROM app.support_case WHERE state NOT IN ('resolved', 'closed', 'cancelled') AND assigned_to IS NULL
    UNION ALL SELECT 'breached', count(*)::int FROM app.support_case WHERE state NOT IN ('resolved', 'closed', 'cancelled')
      AND (response_breached_at IS NOT NULL OR resolution_breached_at IS NOT NULL)
    UNION ALL SELECT 'intake_set_aside', count(*)::int FROM app.intake_failure WHERE attempts >= 5
    UNION ALL SELECT 'sweep_age_seconds', coalesce(extract(epoch FROM now() - min(w.at))::int, 0) FROM app.support_sweep w
      WHERE EXISTS (SELECT 1 FROM app.support_case c WHERE c.tenant_id = w.tenant_id AND c.state NOT IN ('resolved', 'closed', 'cancelled'))`);
}
