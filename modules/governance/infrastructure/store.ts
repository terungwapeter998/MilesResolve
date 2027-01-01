// Reads and writes of the governance tables. The database enforces who may do what; checks here give clearer answers.
import { CHECKABLE, checkBody, GovernanceError, REQUEST_STEPS, registerOf } from "../domain/registers.ts";
import { inventory, STORES } from "../domain/inventory.ts";
import { secretIn } from "../domain/security.ts";

interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;
const one = async <T>(tx: Tx, sql: string, params: unknown[] = []) => rows<T>(await tx.query(sql, params))[0];
const need = (tx: Tx, permission: string) => tx.query("SELECT app.require($1)", [permission]);
const TENANT = "app.current_tenant()", ME = "app.current_principal()";
const noSecrets = (...values: unknown[]) => {
  if (secretIn(values)) throw new GovernanceError("governance: that looks like it holds a password or key; leave it out");
};

export async function overview(tx: Tx) {
  await need(tx, "privacy.read");
  return {
    inventory: inventory(), stores: STORES,
    setting: await one(tx, `SELECT require_approved_supplier AS "requireApprovedSupplier", allowed_regions AS "allowedRegions"
      FROM app.governance_setting`) ?? { requireApprovedSupplier: false, allowedRegions: [] },
    findings: await findings(tx),
  };
}

/** What needs someone's attention. Each is a count from records; none of them says the workspace complies with anything. */
export async function findings(tx: Tx): Promise<{ finding: string; count: number }[]> {
  return rows(await tx.query(
    `SELECT * FROM (VALUES
       ('privacy requests past their date', (SELECT count(*) FROM app.privacy_request WHERE due_on < current_date AND state NOT IN ('closed', 'rejected', 'withdrawn'))),
       ('incidents past their notification date', (SELECT count(*) FROM app.governance_incident WHERE state <> 'closed' AND notify_by < now())),
       ('register entries past review', (SELECT count(*) FROM app.governance_record WHERE state = 'approved' AND review_due < current_date)),
       ('legal holds past review', (SELECT count(*) FROM app.governance_hold WHERE released_at IS NULL AND review_due < current_date)),
       ('approved controls with no evidence in a year', (SELECT count(*) FROM app.governance_record r WHERE r.register = 'control' AND r.state = 'approved'
          AND NOT EXISTS (SELECT 1 FROM app.control_evidence e WHERE e.control_key = r.key AND e.period_end > current_date - 365))),
       ('controls whose latest evidence failed', (SELECT count(*) FROM (SELECT DISTINCT ON (control_key) result FROM app.control_evidence
          ORDER BY control_key, period_end DESC, collected_at DESC) x WHERE result = 'failed')),
       ('access to be revoked but still active', (SELECT count(*) FROM app.access_review_item i JOIN app.role_assignment a
          ON a.id = i.assignment_id AND a.state = 'active' WHERE i.decision = 'revoke'))
     ) AS f (finding, count)`)).map((f) => ({ finding: (f as { finding: string }).finding, count: Number((f as { count: string }).count) }));
}

export async function setSetting(tx: Tx, requireApprovedSupplier: boolean, allowedRegions: string[]) {
  await need(tx, "privacy.approve");
  await tx.query(
    `INSERT INTO app.governance_setting (tenant_id, require_approved_supplier, allowed_regions, changed_by)
     VALUES (${TENANT}, $1, $2, ${ME}) ON CONFLICT (tenant_id) DO UPDATE
     SET require_approved_supplier = excluded.require_approved_supplier, allowed_regions = excluded.allowed_regions`,
    [requireApprovedSupplier, allowedRegions]);
}

/** What turning enforcement on would stop: nothing is changed. */
export async function simulate(tx: Tx, allowedRegions: string[]) {
  await need(tx, "privacy.approve");
  const suppliers = rows<{ body: Record<string, unknown>; reviewDue: Date | null }>(await tx.query(
    `SELECT body, review_due AS "reviewDue" FROM app.governance_record WHERE register = 'supplier' AND state = 'approved'`));
  const covered = (field: string) => new Set(suppliers.filter((s) => {
    const regions = (s.body.regions ?? []) as string[];
    return (!s.reviewDue || s.reviewDue.getTime() >= Date.now() - 86_400_000)
      && (allowedRegions.length === 0 || (regions.length > 0 && regions.every((g) => allowedRegions.includes(g))));
  }).flatMap((s) => (s.body[field] ?? []) as string[]));
  const providers = rows<{ name: string; n: number }>(await tx.query(
    `SELECT m.provider AS name, count(*)::int AS n FROM app.ai_attempt a JOIN ai.model m ON m.id = a.model
     WHERE a.started_at > now() - interval '30 days' GROUP BY 1`));
  const connectors = rows<{ name: string; n: number }>(await tx.query(
    "SELECT connector AS name, count(*)::int AS n FROM app.integration_installation WHERE state IN ('active', 'degraded') GROUP BY 1"));
  return {
    providersStopped: providers.filter((p) => !covered("aiProviders").has(p.name)),
    connectorsUncovered: connectors.filter((c) => !covered("connectors").has(c.name)),
    note: "Connectors already active stay active; they could not be activated again.",
  };
}

// ---- registers ----------------------------------------------------------------------------------------------------------
export async function records(tx: Tx, register: string) {
  await need(tx, "privacy.read");
  return rows(await tx.query(
    `SELECT id, key, version, body, state, review_due::text AS "reviewDue", reason, created_by AS "createdBy",
       approved_by AS "approvedBy", approved_at AS "approvedAt" FROM app.governance_record WHERE register = $1
     ORDER BY key, version DESC LIMIT 300`, [registerOf(register)]));
}
export async function saveRecord(tx: Tx, register: string, d: { key: string; body: Record<string, unknown>; reviewDue: string | null; reason: string }) {
  await need(tx, "privacy.manage");
  const name = registerOf(register);
  noSecrets(d.body, d.reason);
  await tx.query(
    `INSERT INTO app.governance_record (tenant_id, register, key, body, review_due, reason, created_by)
     VALUES (${TENANT}, $1, $2, $3, $4, $5, ${ME})`,
    [name, d.key, JSON.stringify(checkBody(name, d.body)), d.reviewDue, d.reason]);
}
export async function moveRecord(tx: Tx, id: string, state: string) {
  await need(tx, state === "approved" ? "privacy.approve" : "privacy.manage");
  await tx.query("UPDATE app.governance_record SET state = $2 WHERE id = $1", [id, state]);
}

// ---- holds --------------------------------------------------------------------------------------------------------------
export async function holds(tx: Tx) {
  await need(tx, "privacy.read");
  return rows(await tx.query(
    `SELECT id, scope, subject_id AS "subjectId", matter, authority, reason, review_due::text AS "reviewDue", placed_at AS "placedAt",
       release_reason AS "releaseReason", released_at AS "releasedAt" FROM app.governance_hold ORDER BY placed_at DESC LIMIT 200`));
}
export async function placeHold(tx: Tx, h: { scope: string; subjectId: string | null; matter: string; authority: string; reason: string; reviewDue: string }) {
  await need(tx, "privacy.manage");
  noSecrets(h.matter, h.authority, h.reason);
  await tx.query(
    `INSERT INTO app.governance_hold (tenant_id, scope, subject_id, matter, authority, reason, review_due, placed_by)
     VALUES (${TENANT}, $1, $2, $3, $4, $5, $6, ${ME})`, [h.scope, h.subjectId, h.matter, h.authority, h.reason, h.reviewDue]);
}
export async function askRelease(tx: Tx, id: string, reason: string) {
  await need(tx, "privacy.manage");
  await tx.query("UPDATE app.governance_hold SET release_reason = $2 WHERE id = $1 AND released_at IS NULL", [id, reason]);
}
export async function release(tx: Tx, id: string) {
  await need(tx, "privacy.approve");
  await tx.query("UPDATE app.governance_hold SET released_at = now() WHERE id = $1", [id]);
}

// ---- consent and restrictions -------------------------------------------------------------------------------------------
export async function permissionsOf(tx: Tx, customer: string) {
  await need(tx, "privacy.read");
  return {
    consents: rows(await tx.query(`SELECT purpose, status, wording_version AS "wordingVersion", collected_via AS "collectedVia",
      jurisdiction, evidence, expires_on::text AS "expiresOn", at FROM app.consent_record WHERE customer_id = $1 ORDER BY seq DESC LIMIT 100`, [customer])),
    restrictions: rows(await tx.query(`SELECT processing, restricted, basis, at FROM app.processing_restriction
      WHERE customer_id = $1 ORDER BY seq DESC LIMIT 100`, [customer])),
  };
}
export async function recordConsent(tx: Tx, c: { customerId: string; purpose: string; status: string; wordingVersion: string;
  collectedVia: string; jurisdiction: string; evidence: string; expiresOn: string | null }) {
  await need(tx, "privacy.manage");
  await tx.query(
    `INSERT INTO app.consent_record (tenant_id, customer_id, purpose, status, wording_version, collected_via, jurisdiction, evidence,
       expires_on, recorded_by) VALUES (${TENANT}, $1, $2, $3, $4, $5, $6, $7, $8, ${ME})`,
    [c.customerId, c.purpose, c.status, c.wordingVersion, c.collectedVia, c.jurisdiction, c.evidence, c.expiresOn]);
}
export async function restrict(tx: Tx, r: { customerId: string; processing: string; restricted: boolean; basis: string }) {
  await need(tx, "privacy.manage");
  await tx.query(
    `INSERT INTO app.processing_restriction (tenant_id, customer_id, processing, restricted, basis, recorded_by)
     VALUES (${TENANT}, $1, $2, $3, $4, ${ME})`, [r.customerId, r.processing, r.restricted, r.basis]);
}

// ---- privacy requests ---------------------------------------------------------------------------------------------------
export async function requests(tx: Tx) {
  await need(tx, "privacy.read");
  return rows(await tx.query(
    `SELECT r.id, r.kind, r.customer_id AS "customerId", r.requester, r.jurisdiction, r.due_on::text AS "dueOn", r.state,
       r.verification, r.decision_note AS "decisionNote",
       coalesce((SELECT jsonb_agg(jsonb_build_object('system', s.system, 'status', s.status, 'found', s.found, 'evidence', s.evidence)
         ORDER BY s.system) FROM app.privacy_step s WHERE s.tenant_id = r.tenant_id AND s.request_id = r.id), '[]') AS steps,
       coalesce((SELECT jsonb_agg(jsonb_build_object('targetSystem', d.target_system, 'operationId', d.operation_id, 'state', o.state,
         'evidence', o.evidence_level, 'refusals', o.refusals, 'at', d.created_at) ORDER BY d.created_at)
         FROM app.privacy_deletion d LEFT JOIN app.operation o ON o.tenant_id = d.tenant_id AND o.id = d.operation_id
         WHERE d.tenant_id = r.tenant_id AND d.request_id = r.id), '[]') AS deletions
     FROM app.privacy_request r ORDER BY r.created_at DESC LIMIT 100`));
}
export async function openRequest(tx: Tx, r: { kind: string; customerId: string | null; receivedVia: string; requester: string;
  jurisdiction: string; dueOn: string; dueBasis: string }) {
  await need(tx, "privacy.manage");
  if (!Object.hasOwn(REQUEST_STEPS, r.kind)) throw new GovernanceError("governance: unknown kind of request");
  await tx.query(
    `INSERT INTO app.privacy_request (tenant_id, kind, customer_id, received_via, requester, jurisdiction, due_on, due_basis, created_by)
     VALUES (${TENANT}, $1, $2, $3, $4, $5, $6, $7, ${ME})`,
    [r.kind, r.customerId, r.receivedVia, r.requester, r.jurisdiction, r.dueOn, r.dueBasis]);
}
export async function moveRequest(tx: Tx, id: string, state: string, d: { customerId?: string | null; verification?: string | null; note?: string | null }) {
  await need(tx, state === "approved" ? "privacy.approve" : "privacy.manage");
  await tx.query(
    `UPDATE app.privacy_request SET state = $2, customer_id = coalesce($3, customer_id), verification = coalesce($4, verification),
       decision_note = coalesce($5, decision_note) WHERE id = $1`, [id, state, d.customerId ?? null, d.verification ?? null, d.note ?? null]);
  if (state !== "executing") return;
  const request = await one<{ kind: string }>(tx, "SELECT kind FROM app.privacy_request WHERE id = $1", [id]);
  for (const system of REQUEST_STEPS[request?.kind ?? ""] ?? []) {
    await tx.query(
      `INSERT INTO app.privacy_step (tenant_id, request_id, system, status, updated_by)
       VALUES (${TENANT}, $1, $2, 'pending', ${ME}) ON CONFLICT DO NOTHING`, [id, system]);
  }
}

/** What the platform can find about one person, by system. Counts, so that looking does not disclose. */
export async function discover(tx: Tx, customer: string) {
  await need(tx, "privacy.manage");
  return rows<{ system: string; found: number; held: boolean }>(await tx.query(
    `WITH family AS (SELECT id FROM app.customer_entity WHERE id = $1 OR merged_into = $1),
          theirs AS (SELECT receipt_id FROM app.interaction_customer WHERE customer_id IN (SELECT id FROM family))
     SELECT system, found::int, app.governance_customer_held(app.current_tenant(), $1) AS held FROM (VALUES
       ('customer_record', (SELECT count(*) FROM app.customer_identifier WHERE customer_id IN (SELECT id FROM family) AND value IS NOT NULL)
                         + (SELECT count(*) FROM app.customer_fact WHERE customer_id IN (SELECT id FROM family) AND value IS NOT NULL)),
       ('messages', (SELECT count(*) FROM app.inbound_receipt WHERE id IN (SELECT receipt_id FROM theirs) AND has_body)),
       ('ai_derived', (SELECT count(*) FROM app.ai_proposal WHERE receipt_id IN (SELECT receipt_id FROM theirs) AND has_payload)
                    + (SELECT count(*) FROM app.interpretation WHERE receipt_id IN (SELECT receipt_id FROM theirs) AND has_result)),
       ('cases', (SELECT count(*) FROM app.support_case WHERE customer_id IN (SELECT id FROM family))),
       ('processing_restriction', (SELECT count(DISTINCT processing) FROM app.processing_restriction p WHERE customer_id = $1
           AND restricted AND NOT EXISTS (SELECT 1 FROM app.processing_restriction q WHERE q.customer_id = p.customer_id
           AND q.processing = p.processing AND q.seq > p.seq))),
       ('consent', (SELECT count(*) FROM (SELECT DISTINCT ON (purpose) status FROM app.consent_record WHERE customer_id = $1
           ORDER BY purpose, seq DESC) c WHERE status = 'given'))
     ) AS x (system, found)`, [customer]));
}

/** Marks a step. "verified" is given only where the platform can look and finds the thing done. */
export async function setStep(tx: Tx, requestId: string, system: string, status: string, evidence: string | null) {
  await need(tx, "privacy.manage");
  noSecrets(evidence);
  let found: number | null = null;
  if (status === "verified") {
    const request = await one<{ customerId: string; kind: string }>(tx,
      `SELECT customer_id AS "customerId", kind FROM app.privacy_request WHERE id = $1`, [requestId]);
    if (!request) throw new GovernanceError("governance: no such request");
    // "verified" only where looking proves it: records gone for an erasure, a restriction or withdrawal on record
    const provable = system === "processing_restriction" || system === "consent"
      || (request.kind === "erasure" && (CHECKABLE as readonly string[]).includes(system));
    if (!provable) throw new GovernanceError("governance: this can only be attested");
    const seen = (await discover(tx, request.customerId)).find((x) => x.system === system);
    found = seen?.found ?? 0;
    if (request.kind === "erasure" && found > 0) {
      throw new GovernanceError(seen?.held ? "governance: on legal hold; mark it blocked" : `governance: ${found} items are still there`);
    }
    if (system === "processing_restriction" && found === 0) throw new GovernanceError("governance: no restriction is recorded");
    if (system === "consent" && found > 0) throw new GovernanceError("governance: consent is still recorded as given");
  }
  await tx.query(
    `UPDATE app.privacy_step SET status = $3, evidence = $4, found = $5 WHERE request_id = $1 AND system = $2`,
    [requestId, system, status, evidence, found]);
}

/** Before asking another system to erase: the request allows it, and nothing to that system is still on its way. */
export async function mayAskToErase(tx: Tx, requestId: string, targetSystem: string) {
  await need(tx, "privacy.manage");
  if (!/^[A-Za-z0-9_.-]{2,60}$/.test(targetSystem)) throw new GovernanceError("governance: name the system with letters, digits, . - _");
  const request = await one(tx, `SELECT 1 FROM app.privacy_request WHERE id = $1 AND kind = 'erasure'
    AND state IN ('executing', 'partially_fulfilled')`, [requestId]);
  if (!request) throw new GovernanceError("governance: an approved erasure request being carried out is needed");
  const open = await one(tx, `SELECT 1 FROM app.privacy_deletion d JOIN app.operation o ON o.tenant_id = d.tenant_id AND o.id = d.operation_id
    WHERE d.request_id = $1 AND d.target_system = $2 AND o.state IN ('awaiting_approval', 'approved', 'executing', 'retrying', 'unknown')`,
    [requestId, targetSystem]);
  if (open) throw new GovernanceError("governance: one is already on its way to that system");
}
/** Records which action carries the request. The action itself is Phase 18's: its approval, sending and outcome. */
export async function linkDeletion(tx: Tx, requestId: string, operationId: string, targetSystem: string) {
  await need(tx, "privacy.manage");
  await tx.query(`INSERT INTO app.privacy_deletion (tenant_id, operation_id, request_id, target_system, created_by)
    VALUES (${TENANT}, $1, $2, $3, ${ME})`, [operationId, requestId, targetSystem]);
  await tx.query(`UPDATE app.privacy_step SET status = 'awaiting_external', evidence = NULL
    WHERE request_id = $1 AND system = 'connected_systems'`, [requestId]);
}

/** Whose record an approved erasure may remove. The caller erases it with Phase 9's function, which asks its own permission. */
export async function customerToErase(tx: Tx, requestId: string): Promise<string> {
  await need(tx, "privacy.manage");
  const request = await one<{ customerId: string }>(tx,
    `SELECT customer_id AS "customerId" FROM app.privacy_request WHERE id = $1 AND kind = 'erasure' AND state = 'executing'`, [requestId]);
  if (!request) throw new GovernanceError("governance: an approved erasure request being carried out is needed");
  return request.customerId;
}

/** A person's data for an access or portability request. Their messages may name others: someone reads it before it leaves. */
export async function accessPackage(tx: Tx, requestId: string) {
  await need(tx, "privacy.export");
  await need(tx, "customer.read");
  const request = await one<{ customerId: string; kind: string }>(tx,
    `SELECT customer_id AS "customerId", kind FROM app.privacy_request WHERE id = $1 AND state IN ('executing', 'approved')
       AND kind IN ('access', 'portability')`, [requestId]);
  if (!request) throw new GovernanceError("governance: an approved access request is needed");
  const family = "(SELECT id FROM app.customer_entity WHERE id = $1 OR merged_into = $1)";
  const limit = 500;
  const list = async (sql: string) => rows(await tx.query(`${sql} LIMIT ${limit + 1}`, [request.customerId]));
  const parts = {
    identifiers: await list(`SELECT kind, value FROM app.customer_identifier WHERE customer_id IN ${family} AND value IS NOT NULL`),
    facts: await list(`SELECT attribute, value, recorded_at AS "recordedAt" FROM app.customer_fact WHERE customer_id IN ${family} AND value IS NOT NULL`),
    messages: await list(`SELECT r.received_at AS "receivedAt", convert_from(r.body, 'UTF8') AS body FROM app.inbound_receipt r
      WHERE r.has_body AND r.id IN (SELECT receipt_id FROM app.interaction_customer WHERE customer_id IN ${family}) ORDER BY r.received_at`),
    cases: await list(`SELECT reference, subject, state, created_at AS "createdAt" FROM app.support_case WHERE customer_id IN ${family}`),
    consents: await list(`SELECT purpose, status, wording_version AS "wordingVersion", at FROM app.consent_record WHERE customer_id IN ${family}`),
  };
  await tx.query(`INSERT INTO app.privacy_disclosure (tenant_id, kind, request_id, taken_by)
    VALUES (${TENANT}, 'access_package', $1, ${ME})`, [requestId]);
  const truncated = Object.entries(parts).filter(([, v]) => v.length > limit).map(([k]) => k);
  return { request: requestId, generatedAt: new Date().toISOString(),
    notice: "Not yet reviewed for other people's information.", truncated,
    notIncluded: ["chat replies and attachments", "model output", "evidence ledger", "backups", "what suppliers hold"],
    ...Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v.slice(0, limit)])) };
}

// ---- incidents ----------------------------------------------------------------------------------------------------------
export async function incidents(tx: Tx) {
  await need(tx, "privacy.read");
  return rows(await tx.query(
    `SELECT i.id, i.class, i.severity, i.title, i.state, i.discovered_at AS "discoveredAt", i.notify_by AS "notifyBy",
       coalesce((SELECT jsonb_agg(jsonb_build_object('seq', e.seq, 'kind', e.kind, 'confirmed', e.confirmed, 'note', e.note, 'at', e.at,
         'corrects', e.corrects) ORDER BY e.seq) FROM app.governance_incident_entry e
         WHERE e.tenant_id = i.tenant_id AND e.incident_id = i.id), '[]') AS entries
     FROM app.governance_incident i ORDER BY i.discovered_at DESC LIMIT 100`));
}
export async function openIncident(tx: Tx, i: { class: string; severity: string; title: string; discoveredAt: Date }) {
  await need(tx, "privacy.manage");
  await tx.query(`INSERT INTO app.governance_incident (tenant_id, class, severity, title, discovered_at, created_by)
    VALUES (${TENANT}, $1, $2, $3, $4, ${ME})`, [i.class, i.severity, i.title, i.discoveredAt]);
}
export async function updateIncident(tx: Tx, id: string, u: { state?: string | null; class?: string | null; notifyBy?: Date | null }) {
  await need(tx, "privacy.manage");
  await tx.query(`UPDATE app.governance_incident SET state = coalesce($2, state), class = coalesce($3, class),
    notify_by = coalesce($4, notify_by) WHERE id = $1`, [id, u.state ?? null, u.class ?? null, u.notifyBy ?? null]);
}
export async function addEntry(tx: Tx, id: string, e: { kind: string; confirmed: boolean; note: string; corrects: number | null }) {
  await need(tx, "privacy.manage");
  noSecrets(e.note);
  await tx.query(`INSERT INTO app.governance_incident_entry (tenant_id, incident_id, kind, confirmed, note, corrects, by)
    VALUES (${TENANT}, $1, $2, $3, $4, $5, ${ME})`, [id, e.kind, e.confirmed, e.note, e.corrects]);
}

// ---- evidence and access reviews ----------------------------------------------------------------------------------------
export async function evidence(tx: Tx) {
  await need(tx, "privacy.read");
  return rows(await tx.query(`SELECT id, control_key AS "controlKey", period_start::text AS "periodStart", period_end::text AS "periodEnd",
    result, source, sha256, note, collected_by AS "collectedBy", reviewed_by AS "reviewedBy" FROM app.control_evidence
    ORDER BY collected_at DESC LIMIT 200`));
}
export async function addEvidence(tx: Tx, e: { controlKey: string; periodStart: string; periodEnd: string; result: string; source: string;
  sha256: string | null; note: string }) {
  await need(tx, "privacy.manage");
  const control = await one(tx, "SELECT 1 FROM app.governance_record WHERE register = 'control' AND key = $1 AND state = 'approved'", [e.controlKey]);
  if (!control) throw new GovernanceError("governance: evidence is for an approved control");
  noSecrets(e.source, e.note);
  await tx.query(`INSERT INTO app.control_evidence (tenant_id, control_key, period_start, period_end, result, source, sha256, note, collected_by)
    VALUES (${TENANT}, $1, $2, $3, $4, $5, $6, $7, ${ME})`,
    [e.controlKey, e.periodStart, e.periodEnd, e.result, e.source, e.sha256, e.note]);
}
export async function reviewEvidence(tx: Tx, id: string) {
  await need(tx, "privacy.approve");
  await tx.query("UPDATE app.control_evidence SET reviewed_by = app.current_principal() WHERE id = $1", [id]);
}
/** Obligations, the controls that answer them and their evidence, as recorded. Not an attestation. */
export async function evidencePackage(tx: Tx) {
  await need(tx, "privacy.export");
  const approved = (register: string) => tx.query(
    `SELECT key, version, body, approved_by AS "approvedBy", approved_at AS "approvedAt", review_due::text AS "reviewDue"
     FROM app.governance_record WHERE register = $1 AND state = 'approved' ORDER BY key`, [register]).then(rows);
  await tx.query(`INSERT INTO app.privacy_disclosure (tenant_id, kind, taken_by) VALUES (${TENANT}, 'evidence_package', ${ME})`);
  return { generatedAt: new Date().toISOString(),
    notice: "Records as entered. This is not a certification, an audit opinion or a statement of legal compliance.",
    obligations: await approved("obligation"), controls: await approved("control"), evidence: await evidence(tx) };
}

export async function accessReviews(tx: Tx) {
  await need(tx, "privacy.read");
  return rows(await tx.query(`SELECT i.review_id AS "reviewId", v.opened_at AS "openedAt", i.assignment_id AS "assignmentId",
    i.principal_id AS "principalId", i.role, i.decision, a.state AS "now" FROM app.access_review_item i
    JOIN app.access_review v ON v.tenant_id = i.tenant_id AND v.id = i.review_id
    LEFT JOIN app.role_assignment a ON a.tenant_id = i.tenant_id AND a.id = i.assignment_id
    ORDER BY v.opened_at DESC, i.principal_id LIMIT 500`));
}
export async function openAccessReview(tx: Tx) {
  await need(tx, "privacy.approve");
  const review = await one<{ id: string }>(tx,
    `INSERT INTO app.access_review (tenant_id, opened_by) VALUES (${TENANT}, ${ME}) RETURNING id`);
  await tx.query(`INSERT INTO app.access_review_item (tenant_id, review_id, assignment_id, principal_id, role)
    SELECT a.tenant_id, $1, a.id, m.principal_id, a.role FROM app.role_assignment a
    JOIN app.membership m ON m.tenant_id = a.tenant_id AND m.id = a.membership_id WHERE a.state = 'active'`, [review!.id]);
}
export async function decideAccess(tx: Tx, reviewId: string, assignmentId: string, decision: string) {
  await need(tx, "privacy.approve");
  await tx.query("UPDATE app.access_review_item SET decision = $3 WHERE review_id = $1 AND assignment_id = $2", [reviewId, assignmentId, decision]);
}

/** For the worker's gauges, across workspaces: numbers only. */
export async function governanceStats(maintenance: Tx) {
  return rows<{ finding: string; n: number }>(await maintenance.query(
    `SELECT * FROM (VALUES
       ('request_overdue', (SELECT count(*)::int FROM app.privacy_request WHERE due_on < current_date AND state NOT IN ('closed', 'rejected', 'withdrawn'))),
       ('incident_past_notify', (SELECT count(*)::int FROM app.governance_incident WHERE state <> 'closed' AND notify_by < now())),
       ('register_past_review', (SELECT count(*)::int FROM app.governance_record WHERE state = 'approved' AND review_due < current_date)),
       ('hold_past_review', (SELECT count(*)::int FROM app.governance_hold WHERE released_at IS NULL AND review_due < current_date))
     ) AS f (finding, n)`));
}
