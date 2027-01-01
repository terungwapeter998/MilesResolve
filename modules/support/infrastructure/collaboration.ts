// Working together on a case: requests, handover, mentions, drafts and one's own availability. The database decides who may.
import type { Tx } from "./store.ts";

const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;
const all = async <T = Record<string, unknown>>(tx: Tx, text: string, params: unknown[] = []) => rows<T>(await tx.query(text, params));

export type RequestKind = "handover" | "assistance" | "follow_up";

export async function ask(tx: Tx, caseId: string, kind: RequestKind, assignee: string, detail: string, dueAt: string | null) {
  return (await all<{ id: string }>(tx, `INSERT INTO app.case_request (tenant_id, case_id, kind, assignee, detail, due_at, created_by)
    VALUES (app.current_tenant(), $1, $2, $3, $4, $5, app.current_principal()) RETURNING id`, [caseId, kind, assignee, detail, dueAt]))[0];
}

/** Accepting a handover moves the case in the same transaction. The guard refuses it if the case has changed hands. */
export async function answer(tx: Tx, requestId: string, state: "accepted" | "declined" | "done" | "withdrawn", words: string | null) {
  const done = await all(tx, "UPDATE app.case_request SET state = $2, answer = coalesce($3, answer) WHERE id = $1 RETURNING id",
    [requestId, state, words]);
  if (done.length === 0) throw new Error("no such request");
}

export const requestsFor = (tx: Tx, caseId: string) => all(tx, `SELECT id, kind, assignee, detail, state, answer, due_at AS "dueAt",
  created_by AS "createdBy", created_at AS "createdAt" FROM app.case_request WHERE case_id = $1 ORDER BY created_at`, [caseId]);

/** Note and names together, so a note that names someone who could not read it is not saved at all. */
export async function noteWithMentions(tx: Tx, caseId: string, body: string, restricted: boolean, mentions: string[]) {
  const note = (await all<{ id: string }>(tx, `INSERT INTO app.case_note (tenant_id, case_id, body, restricted, author)
    VALUES (app.current_tenant(), $1, $2, $3, app.current_principal()) RETURNING id`, [caseId, body, restricted]))[0]!;
  for (const person of new Set(mentions)) {
    await tx.query(`INSERT INTO app.case_mention (tenant_id, note_id, case_id, principal_id)
      VALUES (app.current_tenant(), $1, $2, $3)`, [note.id, caseId, person]);
  }
  return note;
}

export async function saveDraft(tx: Tx, caseId: string, body: string) {
  if (body === "") {
    await tx.query("DELETE FROM app.case_draft WHERE case_id = $1 AND principal_id = app.current_principal()", [caseId]);
    return;
  }
  await tx.query(`INSERT INTO app.case_draft (tenant_id, case_id, principal_id, body) VALUES (app.current_tenant(), $1, app.current_principal(), $2)
    ON CONFLICT (tenant_id, case_id, principal_id) DO UPDATE SET body = excluded.body, updated_at = now()`, [caseId, body]);
}
export async function draftOf(tx: Tx, caseId: string) {
  return (await all<{ body: string; updatedAt: Date }>(tx, `SELECT body, updated_at AS "updatedAt" FROM app.case_draft
    WHERE case_id = $1 AND principal_id = app.current_principal()`, [caseId]))[0] ?? null;
}

/** Across every queue the person is in: one is either taking work or not. */
export async function setAvailability(tx: Tx, available: boolean) {
  await tx.query("SELECT app.require('support.work')");
  await tx.query("UPDATE app.support_queue_member SET available = $1 WHERE principal_id = app.current_principal()", [available]);
}

export async function dismissNotification(tx: Tx, id: string) {
  await tx.query(`UPDATE app.case_notification SET dismissed_at = now(), read_at = coalesce(read_at, now())
    WHERE id = $1 AND principal_id = app.current_principal()`, [id]);
}
