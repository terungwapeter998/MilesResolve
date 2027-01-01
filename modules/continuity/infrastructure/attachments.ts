// Files a customer sends in a web chat. Held in quarantine until a scanner says clean: without a scanner nothing is released.
import { ContinuityError } from "./store.ts";

interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(result: unknown) => (result as { rows: T[] }).rows;
export const MAX_ATTACHMENT_BYTES = 1024 * 1024;

/** The type the bytes actually are, from the few that are accepted; the sender's own claim is not used. */
export function sniff(body: Uint8Array): string | null {
  const starts = (...bytes: number[]) => bytes.every((b, i) => body[i] === b);
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(body);
    return /[\u0000-\u0008\u000e-\u001f]/.test(text) ? null : "text/plain";
  } catch {
    return null;
  }
}
export const safeName = (name: string) => name.replace(/[^A-Za-z0-9 ._-]/g, "_").slice(-100) || "file";

/** Call after the session has been checked and locked in the same transaction. */
export async function storeAttachment(tx: Tx, sessionId: string, filename: string, body: Buffer) {
  const type = body.length > 0 && body.length <= MAX_ATTACHMENT_BYTES ? sniff(body) : null;
  if (!type) throw Object.assign(new Error("attachment: only PNG, JPEG, PDF or text up to 1 MB"), { code: "MR415" });
  await tx.query(
    "INSERT INTO app.chat_attachment (tenant_id, session_id, filename, content_type, body) VALUES (app.current_tenant(), $1, $2, $3, $4)",
    [sessionId, safeName(filename), type, body]);
}

export async function attachmentFile(tx: Tx, id: string) {
  await tx.query("SELECT app.require('support.read')");
  await tx.query("SELECT app.require('customer.read')"); // a customer's own content, as for a message
  const found = rows<{ filename: string; contentType: string; scan: string; body: Buffer | null }>(await tx.query(
    `SELECT filename, content_type AS "contentType", scan, body FROM app.chat_attachment WHERE id = $1`, [id]))[0];
  if (!found?.body) throw new Error("no such attachment");
  if (found.scan !== "clean") throw new ContinuityError(`attachment: not released, its scan is ${found.scan}`);
  await tx.query("INSERT INTO app.attachment_access (tenant_id, attachment_id) VALUES (app.current_tenant(), $1)", [id]);
  return { filename: found.filename, contentType: found.contentType, base64: found.body.toString("base64") };
}

/** For the worker, per workspace and with no person: `verdict` is the scanner, and returns null when it could not decide. */
export async function scanPending(tx: Tx, verdict: (body: Buffer) => Promise<"clean" | "rejected" | null>) {
  const pending = rows<{ id: string; body: Buffer }>(await tx.query(
    "SELECT id, body FROM app.chat_attachment WHERE scan = 'pending' AND has_body ORDER BY at LIMIT 10 FOR UPDATE SKIP LOCKED"));
  let done = 0;
  for (const { id, body } of pending) {
    const said = await verdict(body);
    if (said === null) continue;
    await tx.query("UPDATE app.chat_attachment SET scan = $2 WHERE id = $1", [id, said]);
    done++;
  }
  return done;
}

export async function unscannedWorkspaces(maintenance: Tx) {
  return rows<{ tenant: string }>(await maintenance.query(
    "SELECT DISTINCT tenant_id AS tenant FROM app.chat_attachment WHERE scan = 'pending' AND has_body"));
}
