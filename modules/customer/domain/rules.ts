// The matching rules (ruleset 1). Pure: everything they use is in the input, so a decision can be reproduced.
// No similarity and no scores: only an exact, verified identifier associates anything (INV-013).
export const RULESET = 1;
export type Kind = "email" | "phone" | "external";
export interface Identifier { kind: Kind; namespace: string; value: string; assertedVerified?: boolean }
export interface Link { kind: Kind; namespace: string; value: string; customerId: string; state: "observed" | "verified" }
export type Outcome =
  | "EXACT_VERIFIED_MATCH" | "DETERMINISTIC_MATCH" | "NEW_CUSTOMER"       // associate
  | "PROBABLE_MATCH" | "POSSIBLE_MATCH" | "CONFLICT"                      // a person decides
  | "NO_MATCH" | "INSUFFICIENT_EVIDENCE";                                 // leave unidentified
export interface Result { outcome: Outcome; customerId?: string; candidates: string[]; reasons: string[] }

export function normalize(kind: Kind, value: string): string | undefined {
  const v = value.trim();
  if (kind === "email") return /^[^\s@<>]{1,64}@[^\s@<>]{1,255}\.[^\s@<>]{2,}$/.test(v) ? v.toLowerCase() : undefined;
  if (kind === "phone") {
    const digits = v.replace(/[\s().-]/g, "");
    return /^\+[1-9]\d{6,14}$/.test(digits) ? digits : undefined;
  }
  return v.length >= 1 && v.length <= 200 ? v : undefined;
}

export function mask(kind: Kind, value: string): string {
  return kind === "email" ? `${value[0]}***${value.slice(value.indexOf("@"))}` : `***${value.slice(-2)}`;
}

const same = (a: Identifier, b: Link) => a.kind === b.kind && a.namespace === b.namespace && a.value === b.value;

export function decide({ authoritative, identifiers, links }:
  { authoritative: boolean; identifiers: Identifier[]; links: Link[] }): Result {
  const hits = links.filter((l) => identifiers.some((i) => same(i, l)));
  const owners = (found: Link[]) => [...new Set(found.map((l) => l.customerId))].sort();
  const verified = hits.filter((l) => l.state === "verified");
  const all = owners(hits);
  const result = (outcome: Outcome, reasons: string[], customerId?: string, candidates = all): Result =>
    ({ outcome, reasons, candidates, ...(customerId === undefined ? {} : { customerId }) });

  if (identifiers.length === 0) return result("INSUFFICIENT_EVIDENCE", ["no_usable_identifier"]);
  if (owners(verified).length > 1) return result("CONFLICT", ["verified_identifiers_disagree"], undefined, owners(verified));

  const owner = owners(verified)[0];
  if (owner !== undefined) {
    // the owner already has a different identity at a provider this assertion speaks for
    const contradicted = identifiers.some((i) => i.kind === "external"
      && links.some((l) => l.customerId === owner && l.kind === "external" && l.namespace === i.namespace && l.value !== i.value));
    if (contradicted) return result("CONFLICT", ["different_identity_at_same_provider"]);
    if (verified.some((l) => l.kind === "external")) return result("EXACT_VERIFIED_MATCH", ["verified_provider_identifier"], owner);
    if (authoritative && identifiers.some((i) => i.assertedVerified && verified.some((l) => same(i, l)))) {
      return result("DETERMINISTIC_MATCH", ["verified_identifier_from_authoritative_source"], owner);
    }
    return result("PROBABLE_MATCH", ["matching_value_not_verified_by_this_evidence"]);
  }
  // A trusted system's own unknown identifier is a new record there; shared unverified values only raise a duplicate candidate.
  if (authoritative && identifiers.some((i) => i.kind === "external") && !hits.some((l) => l.kind === "external")) {
    return result("NEW_CUSTOMER", ["unknown_provider_identifier"]);
  }
  if (hits.length > 0) return result("POSSIBLE_MATCH", ["shared_unverified_value"]);
  return result("NO_MATCH", ["no_existing_identifier"]);
}
