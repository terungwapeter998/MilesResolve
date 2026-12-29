// What a reviewer does. Permission and safety are enforced by the database on each statement; this adds the events.
import { publish } from "../../../libs/events/src/publish.ts";
import { rows, type Tx } from "./resolve.ts";
import { assembleContext } from "./context.ts";

const changed = (tx: Tx, customerId: string, change: string, correlationId: string, otherCustomerId?: string) =>
  publish(tx, { type: "customer.link_changed", version: 1, aggregateType: "customer", aggregateId: customerId, correlationId,
    data: { customerId, change, ...(otherCustomerId ? { otherCustomerId } : {}) } });

export async function openCandidates(tx: Tx, limit = 50) {
  await tx.query("SELECT app.require('customer.merge')");
  return rows<{ customerA: string; customerB: string; classification: string; createdAt: Date }>(await tx.query(
    `SELECT customer_a AS "customerA", customer_b AS "customerB", classification, created_at AS "createdAt"
     FROM app.duplicate_candidate WHERE state = 'open' ORDER BY created_at LIMIT $1`, [limit]));
}

/** Both records side by side, what agrees, what contradicts, and what a merge would move. Values are masked. */
export async function compare(tx: Tx, a: string, b: string) {
  await tx.query("SELECT app.require('customer.merge')");
  const view = (customerId: string) => assembleContext(tx, { customerId, purpose: "identity_review",
    categories: ["profile", "identifiers", "relationships", "interactions"] });
  const [left, right] = [await view(a), await view(b)];
  const matching = rows<{ kind: string }>(await tx.query(
    `SELECT DISTINCT x.kind FROM app.customer_identifier x JOIN app.customer_identifier y ON y.tenant_id = x.tenant_id
       AND y.kind = x.kind AND y.namespace = x.namespace AND y.value = x.value
     WHERE x.customer_id = $1 AND y.customer_id = $2 AND x.state <> 'unlinked' AND y.state <> 'unlinked'`, [a, b])).map((r) => r.kind);
  const blocking = rows(await tx.query(
    `SELECT 1 FROM app.customer_identifier x JOIN app.customer_identifier y ON y.tenant_id = x.tenant_id AND y.kind = 'external'
       AND y.namespace = x.namespace AND y.value <> x.value
     WHERE x.customer_id = $1 AND y.customer_id = $2 AND x.kind = 'external' AND x.state <> 'unlinked' AND y.state <> 'unlinked'`,
    [a, b])).length > 0;
  const moved = (c: typeof left) => ({ identifiers: c.identifiers!.length, facts: c.facts!.length,
    relationships: c.relationships!.length, interactions: c.interactions!.length });
  return { a: left, b: right, matching, blocking: blocking ? ["different_identity_at_same_provider"] : [], wouldMove: moved(left) };
}

/** A person's judgement that two records are different people. It can still be revisited. */
export async function rejectCandidate(tx: Tx, a: string, b: string, reason: string): Promise<void> {
  const [low, high] = [a, b].sort();
  const done = rows(await tx.query(
    `UPDATE app.duplicate_candidate SET state = 'rejected', review_reason = $3
     WHERE customer_a = $1 AND customer_b = $2 AND state = 'open' RETURNING 1`, [low, high, reason]));
  if (done.length === 0) throw new Error("no such candidate");
}

export async function merge(tx: Tx, sourceId: string, survivorId: string, reason: string): Promise<string> {
  const id = rows<{ id: string }>(await tx.query(
    "INSERT INTO app.customer_merge (tenant_id, source_id, survivor_id, reason) VALUES (app.current_tenant(), $1, $2, $3) RETURNING id",
    [sourceId, survivorId, reason]))[0]!.id;
  await changed(tx, sourceId, "merged", id, survivorId);
  return id;
}

export async function reverseMerge(tx: Tx, mergeId: string, reason: string): Promise<void> {
  const merged = rows<{ source: string; survivor: string }>(await tx.query(
    `UPDATE app.customer_merge SET reversed_at = now(), reversal_reason = $2 WHERE id = $1
     RETURNING source_id AS source, survivor_id AS survivor`, [mergeId, reason]))[0];
  if (!merged) throw new Error("no such merge");
  await changed(tx, merged.source, "unmerged", mergeId, merged.survivor);
}

export async function verifyIdentifier(tx: Tx, identifierId: string, method: string): Promise<void> {
  const found = rows<{ customer: string }>(await tx.query(
    `UPDATE app.customer_identifier SET state = 'verified', verification_method = $2 WHERE id = $1 AND state = 'observed'
     RETURNING customer_id AS customer`, [identifierId, method]))[0];
  if (!found) throw new Error("no such unverified identifier");
  await changed(tx, found.customer, "identifier_verified", identifierId);
}

export async function unlinkIdentifier(tx: Tx, identifierId: string): Promise<void> {
  const found = rows<{ customer: string }>(await tx.query(
    "UPDATE app.customer_identifier SET state = 'unlinked' WHERE id = $1 RETURNING customer_id AS customer", [identifierId]))[0];
  if (!found) throw new Error("no such identifier");
  await changed(tx, found.customer, "identifier_unlinked", identifierId);
}

export async function eraseCustomer(tx: Tx, customerId: string, reason: string): Promise<void> {
  await tx.query("INSERT INTO app.customer_erasure (tenant_id, customer_id, reason) VALUES (app.current_tenant(), $1, $2)", [customerId, reason]);
  await changed(tx, customerId, "erased", customerId);
}
