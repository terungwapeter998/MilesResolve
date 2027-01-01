// Reading, annotating and reconciling evidence. Every permission is checked by the database; nothing here writes the chain.
import { checkRecord, sha256, verifyPackage, walk, checkCheckpoints, START,
  type Checkpoint, type EvidenceRecord, type Finding, type Package } from "../domain/chain.ts";
import { assessExecution } from "../domain/completeness.ts";
import type { KeyObject } from "node:crypto";

type Db = { query(text: string, params?: unknown[]): Promise<unknown> };
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;

const RECORD = `e.id, e.tenant_id::text AS tenant, e.seq::text AS seq, e.producer, e.class, e.authority, e.source_ref AS "sourceRef",
  e.subject_state AS "subjectState", e.execution_id::text AS "executionId", e.workflow_id::text AS "workflowId",
  e.correlation_id::text AS "correlationId", e.actor::text AS actor, e.db_user AS "dbUser", ledger.micros(e.occurred_at) AS "occurredAt",
  ledger.micros(e.captured_at) AS "capturedAt", ledger.micros(e.sealed_at) AS "sealedAt", e.payload_sha256 AS "payloadSha256",
  e.record_sha256 AS record, e.chain_sha256 AS chain, p.body AS payload,
  EXISTS (SELECT 1 FROM ledger.erasure x WHERE x.evidence_id = e.id) AS erased`;
const FROM = `FROM ledger.evidence e LEFT JOIN ledger.payload p ON p.evidence_id = e.id`;

export type Subject = { execution: string } | { workflow: string } | { correlation: string };
const COLUMN = { execution: "execution_id", workflow: "workflow_id", correlation: "correlation_id" } as const;
const MOST = 5000;

/** The records about one subject, plus those they refer to (an approval request names its decision, a vote its request). */
async function gather(db: Db, subject: Subject): Promise<EvidenceRecord[]> {
  const [kind, id] = Object.entries(subject)[0] as [keyof typeof COLUMN, string];
  const found = new Map<string, EvidenceRecord>();
  const add = (list: EvidenceRecord[]) => list.forEach((r) => found.set(r.seq, r));
  add(rows<EvidenceRecord>(await db.query(`SELECT ${RECORD} ${FROM} WHERE e.${COLUMN[kind]} = $1 ORDER BY e.seq LIMIT ${MOST}`, [id])));
  for (let hop = 0; hop < 3 && found.size < MOST; hop++) {
    const refs = new Set<string>(), targets = new Set<string>();
    for (const r of found.values()) {
      targets.add(r.id);
      if (r.producer.startsWith("authorization.")) refs.add(r.sourceRef);
      if (r.workflowId && kind === "execution") refs.add(r.workflowId);
      const f = r.payload === null ? {} : (JSON.parse(r.payload) as Record<string, unknown>);
      for (const k of ["decision_id", "request_id", "business_decision_id"]) if (typeof f[k] === "string") refs.add(f[k] as string);
    }
    const before = found.size;
    add(rows<EvidenceRecord>(await db.query(
      `SELECT ${RECORD} ${FROM}
       WHERE e.source_ref = ANY($1::text[]) OR (e.producer LIKE 'authorization.%' AND e.correlation_id::text = ANY($1::text[]))
          OR p.body::jsonb ->> 'decision_id' = ANY($1::text[]) OR p.body::jsonb ->> 'request_id' = ANY($1::text[])
          OR (e.producer = 'ledger.annotation' AND p.body::jsonb ->> 'target_id' = ANY($2::text[]))
       ORDER BY e.seq LIMIT ${MOST}`, [[...refs], [...targets]])));
    if (found.size === before) break;
  }
  return [...found.values()].sort((a, b) => (BigInt(a.seq) < BigInt(b.seq) ? -1 : 1));
}

async function covering(db: Db, seq: string): Promise<Checkpoint | null> {
  return rows<Checkpoint>(await db.query(
    `SELECT seq::text AS seq, chain_sha256 AS chain, key_id AS "keyId", signature FROM ledger.checkpoint
     WHERE seq >= $1 ORDER BY ledger.checkpoint.seq LIMIT 1`, [seq]))[0] ?? null;
}

/** What happened, in chain order, with what is missing and whether the records still match their digests. Reading is recorded. */
export async function reconstruct(db: Db, subject: Subject, purpose: string) {
  await db.query("SELECT app.require('evidence.read')");
  const [kind, id] = Object.entries(subject)[0] as [string, string];
  await db.query(
    `INSERT INTO ledger.access (tenant_id, kind, subject_ref, execution_id, purpose, principal_id)
     VALUES (app.current_tenant(), 'reconstruction', $1, $2, $3, app.current_principal())`,
    [`${kind}:${id}`, kind === "execution" ? id : null, purpose]);
  const records = await gather(db, subject);
  const findings = records.flatMap(checkRecord);
  const waiting = rows<{ n: number }>(await db.query(
    "SELECT count(*)::int AS n FROM ledger.intake WHERE execution_id = $1 OR workflow_id = $1 OR correlation_id = $1", [id]))[0]!.n;
  const last = records.at(-1);
  const checkpointed = last ? (await covering(db, last.seq)) !== null : false;
  return {
    records, findings, waiting,
    // order is the order of sealing: it follows cause within one source row, and is not a global order of events
    ordering: "sealed",
    assessment: "execution" in subject ? assessExecution(records, { findings, waiting, checkpointed }) : null,
  };
}

/** A self-contained package that "verifyPackage" can check elsewhere. */
export async function exportPackage(db: Db, subject: Subject, purpose: string) {
  await db.query("SELECT app.require('evidence.export')");
  const records = await gather(db, subject);
  if (records.length === 0) throw new Error("no such evidence");
  const first = BigInt(records[0]!.seq), last = records.at(-1)!.seq;
  const checkpoint = await covering(db, last);
  const upTo = checkpoint?.seq ?? last;
  if (BigInt(upTo) - first > 100_000n) throw new Error("no such export: the records span too much of the chain; narrow it");
  const links = rows<{ seq: string; record: string }>(await db.query(
    "SELECT seq::text AS seq, record_sha256 AS record FROM ledger.evidence WHERE seq >= $1 AND seq <= $2 ORDER BY ledger.evidence.seq",
    [String(first), upTo]));
  const start = first === 1n ? START : rows<{ chain: string }>(await db.query(
    "SELECT chain_sha256 AS chain FROM ledger.evidence WHERE seq = $1", [String(first - 1n)]))[0]!.chain;
  const pack: Package = { format: "mr-evidence-1", tenant: records[0]!.tenant, records, start: { seq: String(first - 1n), chain: start },
    links, checkpoint };
  const digest = sha256(JSON.stringify(pack));
  const execution = "execution" in subject ? subject.execution : null;
  const { id } = rows<{ id: string }>(await db.query(
    `INSERT INTO ledger.export (tenant_id, execution_id, purpose, records, package_sha256, principal_id)
     VALUES (app.current_tenant(), $1, $2, $3, $4, app.current_principal()) RETURNING id`,
    [execution, purpose, records.length, digest]))[0]!;
  return { exportId: id, sha256: digest, package: pack };
}
export { verifyPackage };

export async function evidenceOverview(db: Db) {
  await db.query("SELECT app.require('evidence.read')");
  const cases = rows(await db.query(
    `SELECT id, kind, subject_ref AS "subjectRef", execution_id AS "executionId", state, method, resolution,
       proposed_by AS "proposedBy", resolved_by AS "resolvedBy", detected_at AS "detectedAt"
     FROM ledger.discrepancy WHERE state <> 'closed' ORDER BY detected_at DESC LIMIT 100`));
  const verification = rows(await db.query("SELECT ok, checked::text AS checked, findings, at FROM ledger.verification ORDER BY at DESC LIMIT 1"))[0] ?? null;
  const holds = rows(await db.query(
    `SELECT id, execution_id AS "executionId", class, authority, reason, placed_at AS "placedAt" FROM ledger.hold
     WHERE released_at IS NULL ORDER BY placed_at DESC LIMIT 100`));
  const retention = rows(await db.query("SELECT DISTINCT ON (class) class, days, reason, at FROM ledger.retention ORDER BY class, at DESC"));
  const sealing = rows<{ records: string; waiting: string }>(await db.query(
    "SELECT (SELECT count(*) FROM ledger.evidence)::text AS records, (SELECT count(*) FROM ledger.intake)::text AS waiting"))[0]!;
  const access = rows(await db.query(
    `SELECT kind, subject_ref AS "subjectRef", purpose, principal_id AS "principalId", at FROM ledger.access ORDER BY at DESC LIMIT 50`));
  return { cases, verification, holds, retention, sealing, access };
}

export async function annotate(db: Db, n: { targetId: string; kind: string; relatedId: string | null; statement: string }) {
  return rows<{ id: string }>(await db.query(
    `INSERT INTO ledger.annotation (tenant_id, target_id, kind, related_id, statement, made_by)
     VALUES (app.current_tenant(), $1, $2, $3, $4, app.current_principal()) RETURNING id`,
    [n.targetId, n.kind, n.relatedId, n.statement]))[0]!;
}

export async function reportDiscrepancy(db: Db, subjectRef: string, executionId: string | null) {
  await db.query("SELECT app.require('evidence.reconcile')");
  return rows<{ id: string }>(await db.query(
    "INSERT INTO ledger.discrepancy (tenant_id, kind, subject_ref, execution_id) VALUES (app.current_tenant(), 'reported', $1, $2) RETURNING id",
    [subjectRef, executionId]))[0]!;
}

/** The database decides which moves are allowed and by whom. A resolution changes no business record. */
export async function moveDiscrepancy(db: Db, id: string, state: string, method: string | null, resolution: string | null) {
  const done = await db.query(
    "UPDATE ledger.discrepancy SET state = $2, method = coalesce($3, method), resolution = coalesce($4, resolution) WHERE id = $1 RETURNING id",
    [id, state, method, resolution]);
  if (rows(done).length === 0) throw new Error("no such case");
}

export async function placeHold(db: Db, n: { executionId: string | null; class: string | null; authority: string; reason: string }) {
  return rows<{ id: string }>(await db.query(
    `INSERT INTO ledger.hold (tenant_id, execution_id, class, authority, reason, placed_by)
     VALUES (app.current_tenant(), $1, $2, $3, $4, app.current_principal()) RETURNING id`,
    [n.executionId, n.class, n.authority, n.reason]))[0]!;
}
export async function releaseHold(db: Db, id: string, reason: string) {
  const done = await db.query("UPDATE ledger.hold SET release_reason = $2 WHERE id = $1 AND released_at IS NULL RETURNING id", [id, reason]);
  if (rows(done).length === 0) throw new Error("no such hold");
}
export async function setEvidenceRetention(db: Db, evidenceClass: string, days: number | null, reason: string) {
  await db.query(
    "INSERT INTO ledger.retention (tenant_id, class, days, reason, set_by) VALUES (app.current_tenant(), $1, $2, $3, app.current_principal())",
    [evidenceClass, days, reason]);
}
export async function redact(db: Db, evidenceId: string, reason: string) {
  await db.query(
    "INSERT INTO ledger.erasure (tenant_id, evidence_id, basis, reason) VALUES (app.current_tenant(), $1, 'redaction', $2)",
    [evidenceId, reason]);
}

// ---- run by the ledger process ---------------------------------------------------------------------------------------------

/** Erases content whose retention period has ended and that no hold covers. Digests and the chain stay. */
export async function expireEvidence(db: Db, limit = 500): Promise<number> {
  const done = await db.query(
    `INSERT INTO ledger.erasure (tenant_id, evidence_id, basis, reason)
     SELECT e.tenant_id, e.id, 'retention', 'retention period ended'
     FROM ledger.evidence e
     JOIN (SELECT DISTINCT ON (class) class, days FROM ledger.retention ORDER BY class, at DESC) r ON r.class = e.class
     WHERE r.days IS NOT NULL AND e.sealed_at <= now() - make_interval(days => r.days)
       AND NOT EXISTS (SELECT 1 FROM ledger.erasure x WHERE x.evidence_id = e.id)
       AND NOT EXISTS (SELECT 1 FROM ledger.hold h WHERE h.released_at IS NULL
         AND (h.execution_id IS NULL OR h.execution_id = e.execution_id) AND (h.class IS NULL OR h.class = e.class))
     ORDER BY e.seq LIMIT $1 RETURNING evidence_id`, [limit]);
  return rows(done).length;
}
export async function detectDiscrepancies(db: Db): Promise<number> {
  return rows<{ n: number }>(await db.query("SELECT ledger.detect() AS n"))[0]!.n;
}

export async function sealWaiting(maintenance: Db): Promise<number> {
  let done = 0;
  for (const { tenant } of rows<{ tenant: string }>(await maintenance.query("SELECT DISTINCT tenant_id AS tenant FROM ledger.intake"))) {
    done += rows<{ n: number }>(await maintenance.query("SELECT ledger.seal($1, 500) AS n", [tenant]))[0]!.n;
  }
  return done;
}
export async function chains(maintenance: Db) {
  return rows<{ tenant: string; seq: string; chain: string; signed: string }>(await maintenance.query(
    `SELECT h.tenant_id::text AS tenant, h.seq::text AS seq, h.chain_sha256 AS chain,
       coalesce((SELECT max(c.seq) FROM ledger.checkpoint c WHERE c.tenant_id = h.tenant_id), 0)::text AS signed
     FROM ledger.head h`));
}
export async function saveCheckpoint(maintenance: Db, tenant: string, c: Checkpoint) {
  await maintenance.query(
    `INSERT INTO ledger.checkpoint (tenant_id, seq, chain_sha256, key_id, signature) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (tenant_id, seq) DO NOTHING`, [tenant, c.seq, c.chain, c.keyId, c.signature]);
}

/** One workspace's whole chain against its head, its stored checkpoints and those anchored outside the database. It reports and
 * records; it never repairs. ponytail: every record every time; verify from the last good checkpoint when that is too slow. */
export async function verifyChain(maintenance: Db, tenant: string, anchored: readonly Checkpoint[], publicKeys: ReadonlyMap<string, KeyObject>) {
  const findings: Finding[] = [];
  const seen = new Map<string, string>();
  let at = { seq: 0n, chain: START };
  // the head is read first: the walk must reach at least this far
  const head = rows<{ seq: string; chain: string }>(await maintenance.query(
    "SELECT seq::text AS seq, chain_sha256 AS chain FROM ledger.head WHERE tenant_id = $1", [tenant]))[0];
  for (;;) {
    const page = rows<EvidenceRecord>(await maintenance.query(
      `SELECT ${RECORD} ${FROM} WHERE e.tenant_id = $1 AND e.seq > $2 ORDER BY e.seq LIMIT 1000`, [tenant, String(at.seq)]));
    if (page.length === 0) break;
    const step = walk(page, at);
    findings.push(...step.findings);
    step.chains.forEach((v, k) => seen.set(k, v));
    at = step.end;
    if (page.length < 1000) break;
  }
  if (head && BigInt(head.seq) > at.seq) findings.push({ kind: "truncated", seq: head.seq });
  else if (head && seen.get(head.seq) !== head.chain) findings.push({ kind: "head_mismatch", seq: head.seq });
  const stored = rows<Checkpoint>(await maintenance.query(
    `SELECT seq::text AS seq, chain_sha256 AS chain, key_id AS "keyId", signature FROM ledger.checkpoint WHERE tenant_id = $1`, [tenant]));
  findings.push(...checkCheckpoints(stored, tenant, seen, publicKeys), ...checkCheckpoints(anchored, tenant, seen, publicKeys));
  const known = new Set(anchored.map((c) => c.seq));
  for (const c of stored) if (!known.has(c.seq)) findings.push({ kind: "anchor_missing", seq: c.seq });
  await maintenance.query("INSERT INTO ledger.verification (tenant_id, checked, ok, findings) VALUES ($1, $2, $3, $4)",
    [tenant, String(seen.size), findings.length === 0, JSON.stringify(findings.slice(0, 100))]);
  return findings;
}

export async function ledgerStats(maintenance: Db) {
  return rows<{ metric: string; n: number }>(await maintenance.query(
    `SELECT 'waiting' AS metric, count(*)::int AS n FROM ledger.intake
     UNION ALL SELECT 'oldest_waiting_seconds', coalesce(extract(epoch FROM now() - min(captured_at)), 0)::int FROM ledger.intake
     UNION ALL SELECT 'open_cases', count(*)::int FROM ledger.discrepancy WHERE state NOT IN ('resolved', 'closed')
     UNION ALL SELECT 'broken_chains', count(*)::int FROM
       (SELECT DISTINCT ON (tenant_id) ok FROM ledger.verification ORDER BY tenant_id, at DESC) v WHERE NOT ok
     UNION ALL SELECT 'records', coalesce(sum(seq), 0)::int FROM ledger.head`));
}
