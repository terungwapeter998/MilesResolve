// Retention, monitoring counts, finding records, and putting data back after a reversed merge.
import { publish } from "../../../libs/events/src/publish.ts";
import { mask, normalize, type Kind } from "../domain/rules.ts";
import { rows, type Tx } from "./resolve.ts";

const changed = (tx: Tx, customerId: string, change: string, correlationId: string, otherCustomerId?: string) =>
  publish(tx, { type: "customer.link_changed", version: 1, aggregateType: "customer", aggregateId: customerId, correlationId,
    data: { customerId, change, ...(otherCustomerId ? { otherCustomerId } : {}) } });

// ---- retention ----------------------------------------------------------------------------------------------------------------
export async function retentionDays(tx: Tx): Promise<number | null> {
  await tx.query("SELECT app.require('customer.read')");
  return rows<{ days: number | null }>(await tx.query("SELECT inactive_days AS days FROM app.customer_retention"))[0]?.days ?? null;
}

/** Null turns automatic erasure off. */
export async function setRetention(tx: Tx, days: number | null): Promise<void> {
  await tx.query(`INSERT INTO app.customer_retention (tenant_id, inactive_days) VALUES (app.current_tenant(), $1)
                  ON CONFLICT (tenant_id) DO UPDATE SET inactive_days = EXCLUDED.inactive_days`, [days]);
}

/** The worker's sweep over tenants that set a period. Cross-tenant: tenant ids only. */
export async function tenantsWithRetention(maintenance: Tx): Promise<string[]> {
  return rows<{ tenant: string }>(await maintenance.query(
    "SELECT tenant_id AS tenant FROM app.customer_retention WHERE inactive_days IS NOT NULL")).map((r) => r.tenant);
}

/** Inside one tenant, with no person. The database re-checks each customer before erasing it. */
export async function expireCustomers(tx: Tx, limit = 100): Promise<number> {
  const due = rows<{ id: string }>(await tx.query("SELECT identity_resolution.due($1) AS id", [limit]));
  for (const { id } of due) {
    await tx.query(`INSERT INTO app.customer_erasure (tenant_id, customer_id, cause, reason)
                    VALUES (app.current_tenant(), $1, 'retention', 'retention period elapsed with no activity')`, [id]);
    await changed(tx, id, "erased", id);
  }
  return due.length;
}

export async function identityStats(maintenance: Tx): Promise<{ metric: string; label: string; value: number }[]> {
  return rows<{ metric: string; label: string; value: string }>(await maintenance.query("SELECT * FROM identity_resolution.stats()"))
    .map((r) => ({ metric: r.metric, label: r.label, value: Number(r.value) }));
}

// ---- identity sources ---------------------------------------------------------------------------------------------------------
export interface Source {
  id: string; system: "connection" | "provider" | "manual"; account: string; label: string; authoritative: boolean; revokedAt: Date | null;
}

export async function identitySources(tx: Tx): Promise<Source[]> {
  await tx.query("SELECT app.require('customer.administer')");
  return rows<Source>(await tx.query(
    `SELECT id, system, account, label, authoritative, revoked_at AS "revokedAt" FROM app.identity_source ORDER BY created_at`));
}

/** Until a source is registered, what it says is recorded as nobody's. The database decides who may register one. */
export async function registerSource(tx: Tx, s: Pick<Source, "system" | "account" | "label" | "authoritative">): Promise<string> {
  return rows<{ id: string }>(await tx.query(
    `INSERT INTO app.identity_source (tenant_id, system, account, label, authoritative)
     VALUES (app.current_tenant(), $1, $2, $3, $4) RETURNING id`, [s.system, s.account, s.label, s.authoritative]))[0]!.id;
}

/** Final. What it says afterwards is recorded as nobody's; what it already gave stays. */
export async function revokeSource(tx: Tx, id: string): Promise<void> {
  const done = rows(await tx.query("UPDATE app.identity_source SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING 1", [id]));
  if (done.length === 0) throw new Error("no such source");
}

// ---- finding records ----------------------------------------------------------------------------------------------------------
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export interface Found { id: string; kind: string; state: string; name: string | null; identifier: string | null }

/** By id, exact address or telephone number, or exact provider identifier. With no term, the newest records. Never a partial match. */
export async function findCustomers(tx: Tx, term: string): Promise<Found[]> {
  await tx.query("SELECT app.require('customer.read')");
  const t = term.trim();
  const found = rows<{ id: string; kind: string; state: string; name: string | null; ikind: Kind | null; value: string | null }>(
    await tx.query(
      `SELECT c.id, c.kind, c.state,
         (SELECT string_agg(DISTINCT f.value, ' / ') FROM app.customer_fact f WHERE f.customer_id = c.id
            AND f.attribute = 'display_name' AND f.superseded_at IS NULL) AS name, -- disagreement is shown, not settled
         i.kind AS ikind, i.value
       FROM app.customer_entity c
       LEFT JOIN LATERAL (SELECT kind, value FROM app.customer_identifier x WHERE x.customer_id = c.id AND x.state <> 'unlinked'
                          ORDER BY x.kind LIMIT 1) i ON true
       WHERE c.state <> 'erased' AND ($1 = '' OR c.id::text = $1 OR EXISTS (
         SELECT 1 FROM app.customer_identifier x WHERE x.customer_id = c.id AND x.state <> 'unlinked'
           AND ((x.kind = 'email' AND x.value = $2) OR (x.kind = 'phone' AND x.value = $3) OR (x.kind = 'external' AND x.value = $1))))
       ORDER BY c.created_at DESC LIMIT 30`,
      [UUID.test(t) ? t : t.slice(0, 200), normalize("email", t) ?? null, normalize("phone", t) ?? null]));
  return found.map((r) => ({ id: r.id, kind: r.kind, state: r.state, name: r.name,
    identifier: r.ikind && r.value ? mask(r.ikind, r.value) : null }));
}

// ---- after a merge ------------------------------------------------------------------------------------------------------------
export interface Merge { id: string; sourceId: string; survivorId: string; reason: string; at: Date; reversedAt: Date | null }

export async function mergesOf(tx: Tx, customerId: string): Promise<Merge[]> {
  await tx.query("SELECT app.require('customer.merge')");
  return rows<Merge>(await tx.query(
    `SELECT id, source_id AS "sourceId", survivor_id AS "survivorId", reason, at, reversed_at AS "reversedAt"
     FROM app.customer_merge WHERE $1 IN (source_id, survivor_id) ORDER BY at DESC LIMIT 50`, [customerId]));
}

export interface Arrival { id: string; what: "identifiers" | "facts" | "relationships" | "interactions"; summary: string; at: Date }

/** What reached the survivor while the two records were one, and is still there. */
export async function arrivals(tx: Tx, mergeId: string): Promise<Arrival[]> {
  await tx.query("SELECT app.require('customer.merge')");
  const found = rows<Arrival & { kind: Kind | null }>(await tx.query(
    `WITH m AS (SELECT survivor_id, at, reversed_at FROM app.customer_merge WHERE id = $1 AND reversed_at IS NOT NULL)
     SELECT i.id, 'identifiers' AS what, i.value AS summary, i.kind, i.first_seen_at AS at FROM app.customer_identifier i, m
       WHERE i.customer_id = m.survivor_id AND i.state <> 'unlinked' AND i.first_seen_at > m.at AND i.first_seen_at <= m.reversed_at
     UNION ALL SELECT f.id, 'facts', f.attribute, NULL, f.recorded_at FROM app.customer_fact f, m
       WHERE f.customer_id = m.survivor_id AND f.superseded_at IS NULL AND f.recorded_at > m.at AND f.recorded_at <= m.reversed_at
     UNION ALL SELECT r.id, 'relationships', r.relation, NULL, r.recorded_at FROM app.customer_relationship r, m
       WHERE m.survivor_id IN (r.person_id, r.organisation_id) AND r.ended_at IS NULL AND r.recorded_at > m.at AND r.recorded_at <= m.reversed_at
     UNION ALL SELECT x.receipt_id, 'interactions', x.receipt_id::text, NULL, x.linked_at FROM app.interaction_customer x, m
       WHERE x.customer_id = m.survivor_id AND x.linked_at > m.at AND x.linked_at <= m.reversed_at
     ORDER BY at`, [mergeId]));
  return found.map(({ kind, ...a }) => ({ ...a, summary: kind ? mask(kind, a.summary) : a.summary }));
}

export type Selected = Partial<Record<Arrival["what"], string[]>>;

/** Moves the chosen arrivals from the survivor back to the source of the reversed merge. */
export async function reassign(tx: Tx, mergeId: string, chosen: Selected, reason: string): Promise<void> {
  const moved = rows<{ id: string }>(await tx.query(
    `INSERT INTO app.customer_reassignment (tenant_id, merge_id, identifiers, facts, relationships, interactions, reason)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6) RETURNING id`,
    [mergeId, chosen.identifiers ?? [], chosen.facts ?? [], chosen.relationships ?? [], chosen.interactions ?? [], reason]))[0]!.id;
  const merge = rows<{ source: string; survivor: string }>(await tx.query(
    "SELECT source_id AS source, survivor_id AS survivor FROM app.customer_merge WHERE id = $1", [mergeId]))[0]!;
  await changed(tx, merge.survivor, "reassigned", moved, merge.source);
}
