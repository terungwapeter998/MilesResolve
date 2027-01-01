// The verifier's own implementation of the encoding in libs/ledger/sql/001_evidence_ledger.sql, so that the database is not
// asked to vouch for itself. Encoding "mr1": each part as "<byte length>:<value>", absent as "~", concatenated.
import { createHash, sign, verify, type KeyObject } from "node:crypto";

export interface EvidenceRecord {
  id: string; tenant: string; seq: string; producer: string; class: string; authority: string; sourceRef: string;
  subjectState: string | null; executionId: string | null; workflowId: string | null; correlationId: string | null;
  actor: string | null; dbUser: string; occurredAt: string; capturedAt: string; sealedAt: string; // microseconds since 1970, UTC
  payloadSha256: string; record: string; chain: string;
  payload: string | null; erased: boolean;
}
export interface Checkpoint { seq: string; chain: string; keyId: string; signature: string }
export type FindingKind = "gap" | "record_mismatch" | "chain_mismatch" | "payload_mismatch" | "payload_missing"
  | "head_mismatch" | "checkpoint_mismatch" | "bad_signature" | "unknown_key" | "truncated" | "anchor_missing";
export interface Finding { kind: FindingKind; seq: string }

export const START = "0".repeat(64);
export const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
export const canonical = (parts: readonly (string | null)[]) =>
  parts.map((p) => (p === null ? "~" : `${Buffer.byteLength(p, "utf8")}:${p}`)).join("");

export const recordDigest = (r: Omit<EvidenceRecord, "record" | "chain" | "payload" | "erased">) => sha256(canonical([
  "mr1", r.id, r.tenant, r.seq, r.producer, r.class, r.authority, r.sourceRef, r.subjectState, r.executionId, r.workflowId,
  r.correlationId, r.actor, r.dbUser, r.occurredAt, r.capturedAt, r.sealedAt, r.payloadSha256]));
export const chainDigest = (previous: string, record: string) => sha256(canonical(["mr1c", previous, record]));

/** A record on its own: its fields still match its digest, and its content still matches what the digest was taken of. */
export function checkRecord(r: EvidenceRecord): Finding[] {
  const found: Finding[] = [];
  if (recordDigest(r) !== r.record) found.push({ kind: "record_mismatch", seq: r.seq });
  if (r.payload === null) {
    if (!r.erased) found.push({ kind: "payload_missing", seq: r.seq });
  } else if (sha256(r.payload) !== r.payloadSha256) {
    found.push({ kind: "payload_mismatch", seq: r.seq });
  }
  return found;
}

/** Consecutive records of one chain, continuing from "from". Returns where the chain got to, so that pages can be joined. */
export function walk(records: readonly EvidenceRecord[], from: { seq: bigint; chain: string }) {
  const findings: Finding[] = [];
  const chains = new Map<string, string>();
  let { seq, chain } = from;
  for (const r of records) {
    if (BigInt(r.seq) !== seq + 1n) findings.push({ kind: "gap", seq: String(seq + 1n) });
    findings.push(...checkRecord(r));
    const expected = chainDigest(chain, r.record);
    if (expected !== r.chain) findings.push({ kind: "chain_mismatch", seq: r.seq });
    seq = BigInt(r.seq);
    chain = r.chain; // carry on from what is stored, so one break is reported once
    chains.set(r.seq, r.chain);
  }
  return { findings, chains, end: { seq, chain } };
}

export const checkpointMessage = (tenant: string, seq: string, chain: string) => Buffer.from(canonical(["mr1s", tenant, seq, chain]), "utf8");
export const signCheckpoint = (key: KeyObject, tenant: string, seq: string, chain: string) =>
  sign(null, checkpointMessage(tenant, seq, chain), key).toString("base64"); // the key names the algorithm (ML-DSA-87)

export function checkSignature(c: Checkpoint, tenant: string, publicKeys: ReadonlyMap<string, KeyObject>): FindingKind | null {
  const key = publicKeys.get(c.keyId);
  if (!key) return "unknown_key";
  return verify(null, checkpointMessage(tenant, c.seq, c.chain), key, Buffer.from(c.signature, "base64")) ? null : "bad_signature";
}

/** Checkpoints against the chain as walked: "chains" must hold every sequence number they name, or the chain was cut. */
export function checkCheckpoints(checkpoints: readonly Checkpoint[], tenant: string, chains: ReadonlyMap<string, string>,
  publicKeys: ReadonlyMap<string, KeyObject>): Finding[] {
  const found: Finding[] = [];
  for (const c of checkpoints) {
    const bad = checkSignature(c, tenant, publicKeys);
    if (bad) found.push({ kind: bad, seq: c.seq });
    const at = chains.get(c.seq);
    if (at === undefined) found.push({ kind: "truncated", seq: c.seq });
    else if (at !== c.chain) found.push({ kind: "checkpoint_mismatch", seq: c.seq });
  }
  return found;
}

export interface Package {
  format: "mr-evidence-1"; tenant: string; records: EvidenceRecord[];
  start: { seq: string; chain: string }; links: { seq: string; record: string }[]; checkpoint: Checkpoint | null;
}

/** An export, checked without the platform: every included record is intact and sits in the chain that the checkpoint signed.
 * It does not show that nothing was left out of the selection. */
export function verifyPackage(p: Package, publicKeys: ReadonlyMap<string, KeyObject>): { findings: Finding[]; signed: boolean } {
  const findings: Finding[] = [];
  const digests = new Map<string, string>();
  const chains = new Map<string, string>();
  let seq = BigInt(p.start.seq), chain = p.start.chain;
  for (const link of p.links) {
    if (BigInt(link.seq) !== seq + 1n) findings.push({ kind: "gap", seq: String(seq + 1n) });
    seq = BigInt(link.seq);
    chain = chainDigest(chain, link.record);
    digests.set(link.seq, link.record);
    chains.set(link.seq, chain);
  }
  for (const r of p.records) {
    findings.push(...checkRecord(r));
    if (r.tenant !== p.tenant || digests.get(r.seq) !== r.record || chains.get(r.seq) !== r.chain) {
      findings.push({ kind: "chain_mismatch", seq: r.seq });
    }
  }
  if (p.checkpoint) findings.push(...checkCheckpoints([p.checkpoint], p.tenant, chains, publicKeys));
  return { findings, signed: p.checkpoint !== null };
}
