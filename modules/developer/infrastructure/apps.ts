// Marketplace applications, consent and sandboxes, from a workspace administrator's side. The database decides.
import { keyHash, newToken } from "../domain/keys.ts";
import type { Tx } from "./store.ts";

const all = async <T>(tx: Tx, text: string, params?: unknown[]) => ((await tx.query(text, params)) as { rows: T[] }).rows;

export async function marketplace(tx: Tx) {
  return {
    apps: await all(tx, `SELECT id, name, description, redirect_uris AS "redirectUris", scopes, state, own,
        installed_client AS "installedClient", review_note AS "reviewNote" FROM app.marketplace()`),
    sandboxes: await all(tx, `SELECT id, name, expires_at AS "expiresAt", closed_at AS "closedAt" FROM app.sandboxes()`),
  };
}
/** The secret is returned once; only its digest is kept. */
export async function registerApp(tx: Tx, name: string, description: string, redirectUris: string[], scopes: string[]) {
  const secret = newToken("mrs");
  const [made] = await all<{ id: string }>(tx, "SELECT app.register_app($1, $2, $3, $4, $5) AS id",
    [name, description, redirectUris, scopes, keyHash(secret)]);
  return { id: made!.id, secret };
}
export async function submitApp(tx: Tx, appId: string) {
  await tx.query("SELECT app.change_app($1, 'submit')", [appId]);
}
export async function newAppSecret(tx: Tx, appId: string) {
  const secret = newToken("mrs");
  await tx.query("SELECT app.change_app($1, 'secret', $2)", [appId, keyHash(secret)]);
  return { id: appId, secret };
}
/** Consent: returns the address to send the person back to, carrying a code that works once for five minutes. */
export async function authorize(tx: Tx, appId: string, redirectUri: string, scopes: string[], challenge: string, state: string) {
  const code = newToken("mrc");
  await tx.query("SELECT app.authorize_app($1, $2, $3, $4, $5)", [appId, redirectUri, scopes, challenge, keyHash(code)]);
  const back = new URL(redirectUri); // registered exactly, and checked by the database above
  back.searchParams.set("code", code);
  back.searchParams.set("state", state);
  return { redirect: back.href };
}
export async function createSandbox(tx: Tx, name: string) {
  const [made] = await all<{ id: string }>(tx, "SELECT app.create_sandbox($1) AS id", [name]);
  return { id: made!.id };
}
export async function closeSandbox(tx: Tx, sandboxId: string) {
  await tx.query("SELECT app.close_sandbox($1)", [sandboxId]);
}
