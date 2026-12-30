// Context for one customer and one purpose, for a signed-in person. A read over the owned tables: nothing is copied or cached.
import { mask, type Kind } from "../domain/rules.ts";
import { rows, type Tx } from "./resolve.ts";

export type Purpose = "support" | "identity_review" | "ai_assist";
export type Category = "profile" | "identifiers" | "relationships" | "interactions";
export interface ContextRequest {
  customerId: string; purpose: Purpose; categories: Category[]; includeSensitive?: boolean; maxAgeDays?: number;
}
export interface Fact {
  attribute: string; value: string; verification: string; sourceId: string; effectiveFrom: Date; recordedAt: Date; stale: boolean;
}
export interface Context {
  customer: { id: string; kind: string; version: number; requestedId: string };
  facts?: Fact[]; conflicts: string[];
  identifiers?: { id: string; kind: Kind; value: string; verification: string; lastSeenAt: Date; stale: boolean }[];
  relationships?: { id: string; relation: string; personId: string; organisationId: string; verification: string }[];
  interactions?: { receiptId: string; linkedAt: Date }[];
  missing: string[]; restricted: string[];
}

export async function assembleContext(tx: Tx, request: ContextRequest): Promise<Context> {
  await tx.query("SELECT app.require('customer.read')");
  const restricted: string[] = [];
  let sensitive = request.includeSensitive === true;
  if (sensitive && request.purpose === "ai_assist") { sensitive = false; restricted.push("sensitive_not_for_ai"); }
  if (sensitive) await tx.query("SELECT app.require('customer.read_sensitive')");

  const found = rows<{ id: string; kind: string; version: number; state: string }>(await tx.query(
    `WITH RECURSIVE chain AS (
       SELECT id, merged_into, kind, version, state, 0 AS n FROM app.customer_entity WHERE id = $1
       UNION ALL SELECT c.id, c.merged_into, c.kind, c.version, c.state, chain.n + 1
       FROM app.customer_entity c JOIN chain ON c.id = chain.merged_into WHERE chain.n < 20)
     SELECT id, kind, version, state FROM chain WHERE merged_into IS NULL`, [request.customerId]))[0];
  if (!found || found.state !== "active") throw new Error("no such customer"); // unknown, another tenant's and erased look the same

  const oldest = Date.now() - (request.maxAgeDays ?? 365) * 86_400_000;
  const context: Context = { customer: { id: found.id, kind: found.kind, version: found.version, requestedId: request.customerId },
    conflicts: [], missing: [], restricted };

  if (request.categories.includes("profile")) {
    const facts = rows<Fact & { classification: string }>(await tx.query(
      `SELECT f.attribute, f.value, f.verification, f.source_id AS "sourceId", f.effective_from AS "effectiveFrom",
              f.recorded_at AS "recordedAt", a.classification
       FROM app.customer_fact f JOIN identity_resolution.fact_attribute a ON a.name = f.attribute
       WHERE f.customer_id = $1 AND f.superseded_at IS NULL AND f.value IS NOT NULL ORDER BY f.attribute, f.recorded_at`, [found.id]));
    for (const f of facts) if (f.classification === "sensitive" && !sensitive) restricted.push(f.attribute);
    context.facts = facts.filter((f) => sensitive || f.classification !== "sensitive")
      .map(({ classification: _, ...f }) => ({ ...f, stale: f.recordedAt.getTime() < oldest }));
    const values = new Map<string, Set<string>>();
    for (const f of context.facts) (values.get(f.attribute) ?? values.set(f.attribute, new Set()).get(f.attribute)!).add(f.value);
    context.conflicts = [...values].filter(([, v]) => v.size > 1).map(([k]) => k);
    if (!values.has("display_name")) context.missing.push("display_name");
  }
  if (request.categories.includes("identifiers")) {
    context.identifiers = rows<{ id: string; kind: Kind; value: string; state: string; lastSeenAt: Date }>(await tx.query(
      `SELECT id, kind, value, state, last_seen_at AS "lastSeenAt" FROM app.customer_identifier
       WHERE customer_id = $1 AND state <> 'unlinked' ORDER BY kind, value`, [found.id]))
      .map((i) => ({ id: i.id, kind: i.kind, value: sensitive ? i.value : mask(i.kind, i.value), verification: i.state,
        lastSeenAt: i.lastSeenAt, stale: i.lastSeenAt.getTime() < oldest }));
  }
  if (request.categories.includes("relationships")) {
    context.relationships = rows<NonNullable<Context["relationships"]>[number]>(await tx.query(
      `SELECT id, relation, person_id AS "personId", organisation_id AS "organisationId", verification
       FROM app.customer_relationship WHERE ended_at IS NULL AND $1 IN (person_id, organisation_id)`, [found.id]));
  }
  if (request.categories.includes("interactions")) {
    context.interactions = rows<NonNullable<Context["interactions"]>[number]>(await tx.query(
      `SELECT receipt_id AS "receiptId", linked_at AS "linkedAt" FROM app.interaction_customer
       WHERE customer_id = $1 ORDER BY linked_at DESC LIMIT 50`, [found.id]));
  }
  await tx.query(`INSERT INTO app.context_access (tenant_id, customer_id, principal_id, purpose, categories, sensitive)
                  VALUES (app.current_tenant(), $1, app.current_principal(), $2, $3, $4)`,
    [found.id, request.purpose, request.categories, sensitive]);
  return context;
}
