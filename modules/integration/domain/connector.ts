// What a connector is. A manifest is code, reviewed with the adapter it describes; the database holds only whether that
// version may be installed (integration.connector). Where a connector may connect is fixed here: a workspace supplies at most
// one name label, never a host or a URL.
export interface Manifest {
  id: string; version: number; provider: string; apiVersion: string;
  capabilities: readonly ("customers.list" | "customers.get" | "webhook")[];
  auth: "bearer" | "shopify_token";
  /** A fixed host, or a suffix after the single label the workspace gives as `account`. */
  host: string;
  requiredScopes: readonly string[];
  /** Canonical field to the provider paths that are joined, in order, to make it. */
  mapping: Readonly<Record<Field, readonly string[]>>;
  docsChecked: string | null;
  limitations: string;
}
export const FIELDS = ["externalId", "name", "email", "phone", "updatedAt"] as const;
export type Field = (typeof FIELDS)[number];

const PATH = /^[a-z_][A-Za-z0-9_]{0,40}(\.[a-z_][A-Za-z0-9_]{0,40}){0,2}$/; // providers use camelCase names

/** Every fault, so that a manifest is fixed in one go. An empty list means valid. */
export function manifestFaults(m: Manifest): string[] {
  const faults: string[] = [];
  if (!/^[a-z][a-z0-9_]{2,39}$/.test(m.id)) faults.push("id");
  if (!Number.isInteger(m.version) || m.version < 1) faults.push("version");
  if (!m.provider || !m.apiVersion || !m.limitations) faults.push("provider, apiVersion and limitations are required");
  if (!m.capabilities.length) faults.push("no capability");
  if (!/^(\.?[a-z0-9-]+)+\.[a-z]{2,}$/.test(m.host)) faults.push("host");
  if (mappingFaults(m.mapping).length) faults.push("mapping");
  if (m.docsChecked !== null && !/^\d{4}-\d{2}-\d{2}$/.test(m.docsChecked)) faults.push("docsChecked");
  return faults;
}

/** A mapping says only which fields to copy from where: there is nothing in it to execute. */
export function mappingFaults(rules: unknown): string[] {
  if (typeof rules !== "object" || rules === null || Array.isArray(rules)) return ["not an object"];
  const r = rules as Record<string, unknown>, faults: string[] = [];
  for (const [target, paths] of Object.entries(r)) {
    if (!(FIELDS as readonly string[]).includes(target)) faults.push(`unknown field: ${target}`);
    else if (!Array.isArray(paths) || paths.length > 3 || !paths.every((p) => typeof p === "string" && PATH.test(p))) faults.push(`paths of ${target}`);
  }
  if (!Array.isArray(r.externalId) || r.externalId.length !== 1) faults.push("externalId needs exactly one path");
  return faults;
}

/** The host a given installation talks to, or null when the account name is not one label. */
export function hostOf(m: Manifest, account: string | null): string | null {
  if (!m.host.startsWith(".")) return m.host;
  return account && /^[a-z0-9][a-z0-9-]{1,62}$/.test(account) ? `${account}${m.host}` : null;
}
