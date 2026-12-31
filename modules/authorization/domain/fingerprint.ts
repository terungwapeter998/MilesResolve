// Phase 16: one canonical fingerprint of what is being authorized, so that an approval or grant for one thing is not one for
// another. Only flat text, whole numbers and yes/no values are accepted: anything else has no single canonical form here.
// For an external action the database replaces this with the digest of the payload that would actually be sent.
import { createHash } from "node:crypto";

export class InvalidParameters extends Error {}

export interface Operation {
  operation: string;
  resourceType: string;
  resourceId: string;
  parameters?: Record<string, unknown>;
}

export function fingerprint(op: Operation): string {
  const given = op.parameters ?? {};
  const names = Object.keys(given).sort();
  if (names.length > 30) throw new InvalidParameters("too many parameters");
  const parameters = names.map((name) => {
    const value = given[name];
    const ok = typeof value === "boolean" || Number.isSafeInteger(value) || (typeof value === "string" && value.length <= 500);
    if (!/^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(name) || !ok) throw new InvalidParameters(`parameter ${name.slice(0, 60)} is not allowed`);
    return [name, typeof value === "string" ? value.normalize("NFC") : value];
  });
  return createHash("sha256").update(JSON.stringify([op.operation, op.resourceType, op.resourceId, parameters])).digest("hex");
}
