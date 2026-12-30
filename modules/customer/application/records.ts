// Work over records as a whole: the export of one customer's data, the scan for duplicates, and undoing a reassignment.
import { publish } from "../../../libs/events/src/publish.ts";
import { rows, type Tx } from "./resolve.ts";

/** Everything held about one customer and the records merged into it, unmasked. Message words are BC-03's to add. */
export async function exportCustomer(tx: Tx, customerId: string) {
  await tx.query("SELECT app.require('customer.read')");
  await tx.query("SELECT app.require('customer.read_sensitive')");
  const family = rows<{ id: string }>(await tx.query(
    `WITH RECURSIVE f AS (
       SELECT id FROM app.customer_entity WHERE id = $1 AND state = 'active'
       UNION SELECT c.id FROM app.customer_entity c JOIN f ON c.merged_into = f.id)
     SELECT id FROM f`, [customerId])).map((r) => r.id);
  if (family.length === 0) throw new Error("no such customer"); // name the surviving record
  const forFamily = async (sql: string) => rows<Record<string, unknown>>(await tx.query(sql, [family]));
  const data = {
    exportedAt: new Date(), customerId,
    records: await forFamily(`SELECT id, kind, state, merged_into AS "mergedInto", created_at AS "createdAt" FROM app.customer_entity
                       WHERE id = ANY ($1::uuid[])`),
    identifiers: await forFamily(`SELECT customer_id AS "customerId", kind, value, state, source_id AS "sourceId",
      first_seen_at AS "firstSeenAt", last_seen_at AS "lastSeenAt", unlinked_at AS "unlinkedAt"
      FROM app.customer_identifier WHERE customer_id = ANY ($1::uuid[]) ORDER BY first_seen_at`),
    facts: await forFamily(`SELECT customer_id AS "customerId", attribute, value, verification, source_id AS "sourceId",
      effective_from AS "effectiveFrom", recorded_at AS "recordedAt", superseded_at AS "supersededAt"
      FROM app.customer_fact WHERE customer_id = ANY ($1::uuid[]) ORDER BY recorded_at`),
    relationships: await forFamily(`SELECT relation, person_id AS "personId", organisation_id AS "organisationId", verification,
      recorded_at AS "recordedAt", ended_at AS "endedAt" FROM app.customer_relationship
      WHERE person_id = ANY ($1::uuid[]) OR organisation_id = ANY ($1::uuid[]) ORDER BY recorded_at`),
    decisions: await forFamily(`SELECT outcome, reasons, at FROM app.identity_decision WHERE customer_id = ANY ($1::uuid[]) ORDER BY at`),
    interactions: (await forFamily(`SELECT receipt_id AS "receiptId", linked_at AS "linkedAt" FROM app.interaction_customer
      WHERE customer_id = ANY ($1::uuid[]) ORDER BY linked_at DESC`)) as { receiptId: string; linkedAt: Date }[],
    accesses: await forFamily(`SELECT principal_id AS "principalId", purpose, sensitive, at FROM app.context_access
      WHERE customer_id = ANY ($1::uuid[]) ORDER BY at`),
  };
  await tx.query(`INSERT INTO app.context_access (tenant_id, customer_id, principal_id, purpose, categories, sensitive)
                  VALUES (app.current_tenant(), $1, app.current_principal(), 'export', $2, true)`,
    [customerId, ["profile", "identifiers", "relationships", "interactions"]]);
  return data;
}

/** Raises pairs that share an address or number for a person to judge. Nothing is merged. Repeat while it finds 500. */
export async function scanDuplicates(tx: Tx): Promise<{ found: number }> {
  await tx.query("SELECT app.require('customer.merge')");
  const added = rows(await tx.query(
    `INSERT INTO app.duplicate_candidate (tenant_id, customer_a, customer_b, classification)
     SELECT DISTINCT app.current_tenant(), i.customer_id, o.customer_id, 'shared_unverified'
     FROM app.customer_identifier i
     JOIN app.customer_identifier o ON o.tenant_id = i.tenant_id AND o.kind = i.kind AND o.namespace = i.namespace
       AND o.value = i.value AND i.customer_id < o.customer_id AND o.state <> 'unlinked'
     JOIN app.customer_entity a ON a.tenant_id = i.tenant_id AND a.id = i.customer_id AND a.state = 'active'
     JOIN app.customer_entity b ON b.tenant_id = o.tenant_id AND b.id = o.customer_id AND b.state = 'active' AND b.kind = a.kind
     WHERE i.kind <> 'external' AND i.state <> 'unlinked' AND NOT EXISTS (SELECT 1 FROM app.duplicate_candidate d
       WHERE d.tenant_id = i.tenant_id AND d.customer_a = i.customer_id AND d.customer_b = o.customer_id)
     LIMIT 500
     ON CONFLICT (tenant_id, customer_a, customer_b) DO NOTHING RETURNING 1`));
  return { found: added.length };
}

export async function reassignmentsOf(tx: Tx, customerId: string) {
  await tx.query("SELECT app.require('customer.merge')");
  return rows<{ id: string; sourceId: string; survivorId: string; reason: string; at: Date; items: number; undone: boolean }>(await tx.query(
    `SELECT r.id, m.source_id AS "sourceId", m.survivor_id AS "survivorId", r.reason, r.at,
       cardinality(r.identifiers) + cardinality(r.facts) + cardinality(r.relationships) + cardinality(r.interactions) AS items,
       EXISTS (SELECT 1 FROM app.customer_reassignment_undo u WHERE u.reassignment_id = r.id) AS undone
     FROM app.customer_reassignment r JOIN app.customer_merge m ON m.tenant_id = r.tenant_id AND m.id = r.merge_id
     WHERE $1 IN (m.source_id, m.survivor_id) ORDER BY r.at DESC LIMIT 50`, [customerId]));
}

export async function undoReassignment(tx: Tx, reassignmentId: string, reason: string): Promise<void> {
  await tx.query("INSERT INTO app.customer_reassignment_undo (tenant_id, reassignment_id, reason) VALUES (app.current_tenant(), $1, $2)",
    [reassignmentId, reason]);
  const merge = rows<{ source: string; survivor: string }>(await tx.query(
    `SELECT m.source_id AS source, m.survivor_id AS survivor FROM app.customer_reassignment r
     JOIN app.customer_merge m ON m.tenant_id = r.tenant_id AND m.id = r.merge_id WHERE r.id = $1`, [reassignmentId]))[0]!;
  await publish(tx, { type: "customer.link_changed", version: 1, aggregateType: "customer", aggregateId: merge.source,
    correlationId: reassignmentId, data: { customerId: merge.source, change: "reassigned", otherCustomerId: merge.survivor } });
}
