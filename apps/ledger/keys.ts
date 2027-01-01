// Signing keys and anchored checkpoints as files. The private key is read by the ledger process only; verifiers need only
// "<dir>/public". A key management service would implement the same two calls (sign, public keys).
import { createPrivateKey, createPublicKey, type KeyObject } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Checkpoint } from "../../modules/evidence/api/index.ts";

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function publicKeys(dir: string): Map<string, KeyObject> {
  const found = new Map<string, KeyObject>();
  let files: string[];
  try {
    files = readdirSync(dir);
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return found; // no key yet: there is nothing signed to check either
    throw error;
  }
  for (const file of files) {
    const id = file.replace(/\.pem$/, "");
    if (file.endsWith(".pem") && ID.test(id)) found.set(id, createPublicKey(readFileSync(join(dir, file))));
  }
  return found;
}

/** The key named in "<dir>/active". Old private keys can be destroyed; their public halves stay for verification. */
export function signingKey(dir: string): { id: string; key: KeyObject } {
  const id = readFileSync(join(dir, "active"), "utf8").trim();
  if (!ID.test(id)) throw new Error("the active key id is not usable");
  return { id, key: createPrivateKey(readFileSync(join(dir, `${id}.key`))) };
}

/** Written once and never over: put this directory on storage that the database's administrators cannot rewrite. */
export function anchor(dir: string, tenant: string, c: Checkpoint) {
  mkdirSync(join(dir, tenant), { recursive: true });
  try {
    writeFileSync(join(dir, tenant, `${c.seq}.json`), JSON.stringify(c), { flag: "wx" });
  } catch (error) {
    if ((error as { code?: string }).code !== "EEXIST") throw error;
  }
}

/** Workspaces that have anchors: they are verified even if the database no longer shows any record of them. */
export function anchoredTenants(dir: string): string[] {
  try {
    return readdirSync(dir).filter((f) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(f));
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return [];
    throw error;
  }
}

export function anchored(dir: string, tenant: string): Checkpoint[] {
  let files: string[];
  try {
    files = readdirSync(join(dir, tenant));
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return [];
    throw error;
  }
  return files.filter((f) => /^\d+\.json$/.test(f)).map((f) => JSON.parse(readFileSync(join(dir, tenant, f), "utf8")) as Checkpoint);
}
