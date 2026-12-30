// What a person records by hand. Everything starts unverified; the database checks the permission on each statement.
import { randomUUID } from "node:crypto";
import { publish } from "../../../libs/events/src/publish.ts";
import { normalize, type Kind } from "../domain/rules.ts";
import { rows, type Tx } from "./resolve.ts";
import { refused } from "./decisions.ts";

export const FACT_ATTRIBUTES = ["display_name", "preferred_language", "company_name", "postal_address", "date_of_birth"] as const;
export const RELATIONS = ["authorised_contact", "billing_contact", "shipping_contact", "representative", "owner"] as const;

const active = async (tx: Tx, customerId: string) => {
  const found = rows(await tx.query("SELECT 1 FROM app.customer_entity WHERE id = $1 AND state = 'active' FOR SHARE", [customerId]));
  if (found.length === 0) throw new Error("no such customer");
};
const liveSource = async (tx: Tx, sourceId: string) => {
  const found = rows(await tx.query("SELECT 1 FROM app.identity_source WHERE id = $1 AND revoked_at IS NULL", [sourceId]));
  if (found.length === 0) throw new Error("no such source");
};

export async function createCustomer(tx: Tx, kind: "individual" | "organisation"): Promise<string> {
  await tx.query("SELECT app.require('customer.write')");
  const id = randomUUID();
  await tx.query("INSERT INTO app.customer_entity (tenant_id, id, kind, created_via) VALUES (app.current_tenant(), $1, $2, 'manual')", [id, kind]);
  return id;
}

/** The sources a person may name when recording something by hand. */
export async function manualSources(tx: Tx) {
  await tx.query("SELECT app.require('customer.write')");
  return rows<{ id: string; label: string }>(await tx.query(
    "SELECT id, label FROM app.identity_source WHERE system = 'manual' AND revoked_at IS NULL ORDER BY created_at"));
}

export async function addIdentifier(tx: Tx, customerId: string, i: { kind: Kind; value: string; sourceId: string }): Promise<void> {
  const value = normalize(i.kind, i.value);
  if (value === undefined) throw refused("that is not a usable value: a telephone number needs its + country code");
  await active(tx, customerId);
  await liveSource(tx, i.sourceId);
  const id = rows<{ id: string }>(await tx.query(
    `INSERT INTO app.customer_identifier (tenant_id, customer_id, kind, namespace, value, source_id, state)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, 'observed') RETURNING id`,
    [customerId, i.kind, i.kind === "external" ? i.sourceId : "", value, i.sourceId]))[0]!.id;
  await publish(tx, { type: "customer.link_changed", version: 1, aggregateType: "customer", aggregateId: customerId, correlationId: id,
    data: { customerId, change: "identifier_added" } });
}

/** With `replace`, the current unverified values this source gave for the attribute are superseded by the new one. */
export async function recordFact(tx: Tx, customerId: string,
  f: { attribute: (typeof FACT_ATTRIBUTES)[number]; value: string; sourceId: string; replace: boolean }): Promise<void> {
  await active(tx, customerId);
  await liveSource(tx, f.sourceId);
  const id = rows<{ id: string }>(await tx.query(
    `INSERT INTO app.customer_fact (tenant_id, customer_id, attribute, value, source_id)
     VALUES (app.current_tenant(), $1, $2, $3, $4) RETURNING id`, [customerId, f.attribute, f.value, f.sourceId]))[0]!.id;
  if (f.replace) {
    await tx.query(
      `UPDATE app.customer_fact SET superseded_by = $1 WHERE customer_id = $2 AND attribute = $3 AND source_id = $4
         AND verification = 'unverified' AND superseded_at IS NULL AND id <> $1`, [id, customerId, f.attribute, f.sourceId]);
  }
}

export async function addRelationship(tx: Tx,
  r: { personId: string; organisationId: string; relation: (typeof RELATIONS)[number]; sourceId: string }): Promise<void> {
  await liveSource(tx, r.sourceId);
  await tx.query(
    `INSERT INTO app.customer_relationship (tenant_id, person_id, organisation_id, relation, source_id)
     VALUES (app.current_tenant(), $1, $2, $3, $4)`, [r.personId, r.organisationId, r.relation, r.sourceId]);
}

export async function endRelationship(tx: Tx, id: string): Promise<void> {
  const done = rows(await tx.query("UPDATE app.customer_relationship SET ended_at = now() WHERE id = $1 AND ended_at IS NULL RETURNING 1", [id]));
  if (done.length === 0) throw new Error("no such relationship");
}
