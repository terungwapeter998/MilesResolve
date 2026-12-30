// The messages the rules would not link on their own, and a person's decision about them.
import { randomUUID } from "node:crypto";
import { publish } from "../../../libs/events/src/publish.ts";
import { RULESET } from "../domain/rules.ts";
import { rows, type Tx } from "./resolve.ts";

export const refused = (message: string) => Object.assign(new Error(message), { code: "55000" });

export async function uncertainDecisions(tx: Tx) {
  await tx.query("SELECT app.require('customer.merge')");
  return rows<{ id: string; outcome: string; reasons: string[]; candidates: string[]; receiptId: string; at: Date }>(await tx.query(
    `SELECT d.id, d.outcome, d.reasons, d.candidates::text[] AS candidates, e.record_id AS "receiptId", d.at
     FROM app.identity_decision d JOIN app.identity_evidence e ON e.tenant_id = d.tenant_id AND e.id = d.evidence_id
     WHERE d.customer_id IS NULL AND e.record_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       AND NOT EXISTS (SELECT 1 FROM app.interaction_customer x WHERE x.receipt_id::text = e.record_id)
       AND NOT EXISTS (SELECT 1 FROM app.identity_decision n WHERE n.corrects_id = d.id)
     ORDER BY d.at DESC LIMIT 100`));
}

export async function linksFor(tx: Tx, receiptIds: string[]): Promise<Map<string, string>> {
  await tx.query("SELECT app.require('customer.read')");
  const found = rows<{ receipt: string; customer: string }>(await tx.query(
    `SELECT receipt_id AS receipt, customer_id AS customer FROM app.interaction_customer WHERE receipt_id = ANY ($1::uuid[])`,
    [receiptIds]));
  return new Map(found.map((r) => [r.receipt, r.customer]));
}

/** The caller has checked that the message exists. A link changes afterwards only through a merge or its reversal. */
export async function linkMessage(tx: Tx, receiptId: string, customerId: string, correlationId: string): Promise<void> {
  await tx.query("SELECT app.require('customer.merge')");
  const active = rows(await tx.query("SELECT 1 FROM app.customer_entity WHERE id = $1 AND state = 'active' FOR SHARE", [customerId]));
  if (active.length === 0) throw new Error("no such customer");
  const before = rows<{ id: string; evidence: string | null }>(await tx.query(
    `SELECT d.id, d.evidence_id AS evidence FROM app.identity_decision d
     JOIN app.identity_evidence e ON e.tenant_id = d.tenant_id AND e.id = d.evidence_id
     WHERE e.record_id = $1 ORDER BY d.at DESC LIMIT 1`, [receiptId]))[0];
  const decisionId = rows<{ id: string }>(await tx.query(
    `INSERT INTO app.identity_decision (tenant_id, evidence_id, outcome, ruleset, customer_id, candidates, reasons, corrects_id)
     VALUES (app.current_tenant(), $1, 'MANUAL_LINK', $2, $3, $4, $5, $6) RETURNING id`,
    [before?.evidence ?? null, RULESET, customerId, [], ["person_decided"], before?.id ?? null]))[0]!.id;
  const linked = rows(await tx.query(
    `INSERT INTO app.interaction_customer (tenant_id, receipt_id, customer_id, decision_id)
     VALUES (app.current_tenant(), $1, $2, $3) ON CONFLICT (tenant_id, receipt_id) DO NOTHING RETURNING 1`,
    [receiptId, customerId, decisionId]));
  if (linked.length === 0) throw refused("that message is already linked");
  await publish(tx, { type: "customer.resolved", version: 1, aggregateType: "identity_decision", aggregateId: decisionId,
    correlationId: correlationId || randomUUID(), data: { decisionId, outcome: "MANUAL_LINK", customerId, receiptId } });
}
