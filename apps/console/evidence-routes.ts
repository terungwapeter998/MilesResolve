// Console routes for evidence: reconstruction, export, cases, holds, retention, redaction. The database checks every
// permission. Reading a history and exporting one both need a stated purpose, and are recorded.
import { annotate, evidenceOverview, exportPackage, moveDiscrepancy, placeHold, reconstruct, redact, releaseHold,
  reportDiscrepancy, setEvidenceRetention, type Subject } from "../../modules/evidence/api/index.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
type Input = { ids: string[]; query: URLSearchParams; body: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuid = (v: unknown) => {
  if (typeof v !== "string" || !UUID.test(v)) throw new BadRequest("an id is missing or malformed");
  return v;
};
const optionalId = (v: unknown) => (v === undefined || v === null || v === "" ? null : uuid(v));
const text = (v: unknown, min: number, max: number, what: string) => {
  if (typeof v !== "string" || v.trim().length < min || v.length > max) throw new BadRequest(`${what}: ${min} to ${max} characters`);
  return v.trim();
};
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T => {
  if (!allowed.includes(v as T)) throw new BadRequest(`say one of: ${allowed.join(", ")}`);
  return v as T;
};
const CLASSES = ["execution", "authorization", "approval", "policy", "workflow", "ai", "access", "security", "governance"] as const;
const KINDS = ["execution", "workflow", "correlation"] as const;
const subject = (kind: unknown, id: unknown) => ({ [oneOf(kind, KINDS)]: uuid(id) }) as Subject;
const purpose = (v: unknown) => text(v, 10, 500, "say why");
const reason = (v: unknown) => text(v, 20, 1000, "reason");

export const evidenceRoutes: [method: string, path: RegExp, run: (tx: Tx, input: Input) => Promise<unknown>][] = [
  ["GET", /^\/api\/evidence$/, (tx) => evidenceOverview(tx)],
  // POST, because looking is recorded with its purpose
  ["POST", /^\/api\/evidence\/reconstruct$/, (tx, i) => reconstruct(tx, subject(i.body.kind, i.body.id), purpose(i.body.purpose))],
  ["POST", /^\/api\/evidence\/export$/, (tx, i) => exportPackage(tx, subject(i.body.kind, i.body.id), purpose(i.body.purpose))],
  ["POST", /^\/api\/evidence\/annotations$/, (tx, i) => annotate(tx, {
    targetId: uuid(i.body.targetId), relatedId: optionalId(i.body.relatedId), statement: text(i.body.statement, 20, 1000, "statement"),
    kind: oneOf(i.body.kind, ["note", "corrects", "contradicts", "supports", "supersedes", "reconciles", "compensates"]) })],
  ["POST", /^\/api\/evidence\/cases$/, (tx, i) =>
    reportDiscrepancy(tx, text(i.body.subjectRef, 1, 200, "what it is about"), optionalId(i.body.executionId))],
  ["POST", /^\/api\/evidence\/cases\/([^/]+)$/, (tx, i) => moveDiscrepancy(tx, uuid(i.ids[0]),
    oneOf(i.body.state, ["investigating", "escalated", "proposed", "resolved", "unresolved", "closed"]),
    i.body.method ? text(i.body.method, 3, 200, "how") : null, i.body.resolution ? reason(i.body.resolution) : null)],
  ["POST", /^\/api\/evidence\/holds$/, (tx, i) => placeHold(tx, {
    executionId: optionalId(i.body.executionId), class: i.body.class ? oneOf(i.body.class, CLASSES) : null,
    authority: text(i.body.authority, 3, 200, "who imposes it"), reason: reason(i.body.reason) })],
  ["POST", /^\/api\/evidence\/holds\/([^/]+)\/release$/, (tx, i) => releaseHold(tx, uuid(i.ids[0]), reason(i.body.reason))],
  ["POST", /^\/api\/evidence\/retention$/, (tx, i) => {
    const days = i.body.days;
    if (days !== null && !(Number.isInteger(days) && (days as number) >= 30 && (days as number) <= 36500)) {
      throw new BadRequest("days must be between 30 and 36500, or empty to keep");
    }
    return setEvidenceRetention(tx, oneOf(i.body.class, CLASSES), days as number | null, reason(i.body.reason));
  }],
  ["POST", /^\/api\/evidence\/records\/([^/]+)\/redact$/, (tx, i) => redact(tx, uuid(i.ids[0]), reason(i.body.reason))],
];
