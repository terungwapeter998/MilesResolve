// From an assertion to a recorded decision, in the caller's tenant transaction. The database enforces what may be written.
import { createHash, randomUUID } from "node:crypto";
import { publish } from "../../../libs/events/src/publish.ts";
import { PermanentError } from "../../../libs/events/src/retry.ts";
import { RULESET, decide, normalize, type Identifier, type Kind, type Link, type Result } from "../domain/rules.ts";

export const NORMALIZATION_VERSION = 1;
export interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
export interface Assertion { externalId?: string; email?: string; phone?: string; name?: string; verified?: boolean }
export interface ResolveInput {
  system: "connection" | "provider" | "manual"; account: string;
  recordId: string; observedAt: Date; assertion: Assertion;
  receiptId?: string; correlationId?: string; causationId?: string;
}
export type Resolution = Result & { decisionId: string | null; duplicate: boolean };

export const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;
interface Source { id: string; authoritative: boolean }

function identifiersOf(source: Source, a: Assertion): Identifier[] {
  const found: Identifier[] = [];
  const add = (kind: Kind, raw: string | undefined, namespace: string) => {
    const value = raw === undefined ? undefined : normalize(kind, raw);
    if (value !== undefined) found.push({ kind, namespace, value, ...(a.verified && source.authoritative ? { assertedVerified: true } : {}) });
  };
  add("external", a.externalId, source.id);
  add("email", a.email, "");
  add("phone", a.phone, "");
  return found;
}

export async function resolve(tx: Tx, input: ResolveInput): Promise<Resolution> {
  const source = rows<Source>(await tx.query(
    "SELECT id, authoritative FROM app.identity_source WHERE system = $1 AND account = $2 AND revoked_at IS NULL",
    [input.system, input.account]))[0];
  if (!source) return { outcome: "INSUFFICIENT_EVIDENCE", reasons: ["unregistered_source"], candidates: [], decisionId: null, duplicate: false };

  const identifiers = identifiersOf(source, input.assertion);
  // Concurrent assertions that share any identifier take turns. Sorted, so two of them cannot deadlock.
  for (const key of identifiers.map((i) => `${i.kind}|${i.namespace}|${i.value}`).sort()) {
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended(app.current_tenant()::text || '|' || $1, 0))", [key]);
  }
  const digest = createHash("sha256").update(JSON.stringify([identifiers, input.assertion.name ?? null])).digest("hex");
  const inserted = rows<{ id: string }>(await tx.query(
    `INSERT INTO app.identity_evidence (tenant_id, source_id, record_id, digest, normalization_version, observed_at)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5) ON CONFLICT (tenant_id, source_id, record_id, digest) DO NOTHING RETURNING id`,
    [source.id, input.recordId, digest, NORMALIZATION_VERSION, input.observedAt]))[0];
  if (!inserted) {
    const before = rows<{ id: string; outcome: Result["outcome"]; customer_id: string | null; candidates: string[]; reasons: string[] }>(
      await tx.query(
        `SELECT d.id, d.outcome, d.customer_id, d.candidates::text[] AS candidates, d.reasons FROM app.identity_decision d
         JOIN app.identity_evidence e ON e.tenant_id = d.tenant_id AND e.id = d.evidence_id
         WHERE e.source_id = $1 AND e.record_id = $2 AND e.digest = $3 ORDER BY d.at LIMIT 1`, [source.id, input.recordId, digest]))[0];
    if (!before) throw new PermanentError("evidence_without_decision");
    return { outcome: before.outcome, reasons: before.reasons, candidates: before.candidates, decisionId: before.id, duplicate: true,
      ...(before.customer_id ? { customerId: before.customer_id } : {}) };
  }

  // Candidate retrieval: only links sharing an exact value, plus what their owners hold at the providers being spoken for.
  const links = rows<{ kind: Kind; namespace: string; value: string; customerId: string; state: Link["state"] }>(await tx.query(
    `WITH asked AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS a(kind text, namespace text, value text)),
     hit AS (SELECT DISTINCT i.customer_id FROM asked a JOIN app.customer_identifier i
             ON i.tenant_id = app.current_tenant() AND i.kind = a.kind AND i.namespace = a.namespace AND i.value = a.value
             WHERE i.state <> 'unlinked' ORDER BY i.customer_id LIMIT 20)
     SELECT i.kind, i.namespace, i.value, i.customer_id AS "customerId", i.state FROM app.customer_identifier i
     JOIN hit h ON i.tenant_id = app.current_tenant() AND i.customer_id = h.customer_id
     JOIN app.customer_entity c ON c.tenant_id = i.tenant_id AND c.id = i.customer_id AND c.state = 'active'
     WHERE i.state <> 'unlinked'
       AND EXISTS (SELECT 1 FROM asked a WHERE a.kind = i.kind AND a.namespace = i.namespace)`,
    [JSON.stringify(identifiers)]));
  const result = decide({ authoritative: source.authoritative, identifiers, links });

  let customerId = result.customerId;
  if (result.outcome === "NEW_CUSTOMER") {
    customerId = randomUUID();
    await tx.query("INSERT INTO app.customer_entity (tenant_id, id, created_via) VALUES (app.current_tenant(), $1, 'resolution')", [customerId]);
  }
  const decisionId = rows<{ id: string }>(await tx.query(
    `INSERT INTO app.identity_decision (tenant_id, evidence_id, outcome, ruleset, customer_id, candidates, reasons)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6) RETURNING id`,
    [inserted.id, result.outcome, RULESET, customerId ?? null, result.candidates, result.reasons]))[0]!.id;

  const event = (type: string, aggregateType: string, aggregateId: string, data: Record<string, unknown>) =>
    publish(tx, { type, version: 1, aggregateType, aggregateId, data, correlationId: input.correlationId ?? decisionId,
      ...(input.causationId ? { causationId: input.causationId } : {}) });

  if (customerId) {
    let added = false;
    for (const i of identifiers) {
      const known = rows<{ id: string }>(await tx.query(
        `UPDATE app.customer_identifier SET last_seen_at = now() WHERE customer_id = $1 AND kind = $2 AND namespace = $3 AND value = $4
         AND state <> 'unlinked' RETURNING id`, [customerId, i.kind, i.namespace, i.value]));
      if (known.length > 0) continue;
      // Only the provider's own identifier is verified by the system; addresses stay observed until a person verifies them.
      const verified = i.kind === "external" && source.authoritative;
      await tx.query(
        `INSERT INTO app.customer_identifier (tenant_id, customer_id, kind, namespace, value, source_id, state, verification_method)
         VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, $7)`,
        [customerId, i.kind, i.namespace, i.value, source.id, verified ? "verified" : "observed", verified ? "authoritative_source" : null]);
      added = true;
    }
    const name = input.assertion.name?.trim().slice(0, 500);
    if (name) {
      await tx.query(
        `INSERT INTO app.customer_fact (tenant_id, customer_id, attribute, value, source_id, effective_from)
         SELECT app.current_tenant(), $1, 'display_name', $2, $3, $4 WHERE NOT EXISTS (SELECT 1 FROM app.customer_fact
           WHERE customer_id = $1 AND attribute = 'display_name' AND value = $2 AND superseded_at IS NULL)`,
        [customerId, name, source.id, input.observedAt]);
    }
    if (input.receiptId) {
      await tx.query(`INSERT INTO app.interaction_customer (tenant_id, receipt_id, customer_id, decision_id)
                      VALUES (app.current_tenant(), $1, $2, $3) ON CONFLICT (tenant_id, receipt_id) DO NOTHING`,
        [input.receiptId, customerId, decisionId]);
    }
    if (added) await event("customer.link_changed", "customer", customerId, { customerId, change: "identifier_added" });
  }

  // Duplicate candidates: others sharing a value. A person judges them; nothing here merges.
  const suspects = customerId
    ? rows<{ id: string }>(await tx.query(
        `SELECT DISTINCT o.customer_id AS id FROM app.customer_identifier i JOIN app.customer_identifier o
           ON o.tenant_id = i.tenant_id AND o.kind = i.kind AND o.namespace = i.namespace AND o.value = i.value
         WHERE i.customer_id = $1 AND o.customer_id <> $1 AND i.kind <> 'external' AND i.state <> 'unlinked' AND o.state <> 'unlinked'
         ORDER BY 1 LIMIT 10`, [customerId])).map((r) => [customerId!, r.id])
    : result.candidates.slice(0, 5).flatMap((a, n, all) => all.slice(n + 1).map((b) => [a, b]));
  for (const pair of suspects) {
    const [a, b] = [...pair].sort();
    await tx.query(
      `INSERT INTO app.duplicate_candidate (tenant_id, customer_a, customer_b, classification, decision_id)
       VALUES (app.current_tenant(), $1, $2, $3, $4) ON CONFLICT (tenant_id, customer_a, customer_b) DO NOTHING`,
      [a, b, result.outcome === "CONFLICT" ? "conflicting_verified" : "shared_unverified", decisionId]);
  }
  await event("customer.resolved", "identity_decision", decisionId, { decisionId, outcome: result.outcome,
    ...(customerId ? { customerId } : {}), ...(input.receiptId ? { receiptId: input.receiptId } : {}) });
  return { ...result, ...(customerId ? { customerId } : {}), decisionId, duplicate: false };
}
