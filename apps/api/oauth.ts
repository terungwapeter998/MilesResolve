// OAuth 2.0 for installed applications (RFC 6749, 7636, 7009): authorization code with PKCE and a client secret, rotating
// refresh tokens, revocation. Consent itself happens in the console, where the person is already signed in.
import type { IncomingMessage, ServerResponse } from "node:http";
import { challengeOf, keyHash, looksLikeToken, newToken } from "../../modules/developer/api/index.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

interface Db { query(text: string, params?: unknown[]): Promise<unknown> }

const readForm = (req: IncomingMessage) => new Promise<URLSearchParams>((done, fail) => {
  const parts: Buffer[] = [];
  let size = 0;
  req.on("data", (part: Buffer) => {
    size += part.length;
    if (size > 8192) { fail(new Error("too large")); req.destroy(); } else parts.push(part);
  });
  req.on("error", fail);
  req.on("end", () => done(new URLSearchParams(Buffer.concat(parts).toString("utf8"))));
});

function answer(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", pragma: "no-cache" });
  res.end(JSON.stringify(value));
}
const refuse = (res: ServerResponse, error: string) => answer(res, error === "invalid_client" ? 401 : 400, { error });

/** Handles /oauth/token and /oauth/revoke; false when the path is neither. */
export async function oauth(db: Db, req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
  if (req.method !== "POST" || (path !== "/oauth/token" && path !== "/oauth/revoke")) return false;
  const form = await readForm(req);
  const app = form.get("client_id") ?? "", secret = form.get("client_secret") ?? "";
  if (!UUID.test(app) || !looksLikeToken("mrs", secret)) { refuse(res, "invalid_client"); return true; }
  const one = async (text: string, params: unknown[]) =>
    ((await db.query(text, params)) as { rows: Record<string, unknown>[] }).rows[0]!;

  if (path === "/oauth/revoke") {
    const done = await one("SELECT app.oauth_revoke($1, $2, $3) AS outcome", [app, keyHash(secret), keyHash(form.get("token") ?? "")]);
    if (done.outcome === "ok") answer(res, 200, {}); else refuse(res, String(done.outcome));
    return true;
  }

  const access = newToken("mra"), refresh = newToken("mrt");
  let result: Record<string, unknown>;
  if (form.get("grant_type") === "authorization_code") {
    const code = form.get("code") ?? "", verifier = form.get("code_verifier") ?? "";
    if (!looksLikeToken("mrc", code) || !VERIFIER.test(verifier)) { refuse(res, "invalid_grant"); return true; }
    result = await one("SELECT * FROM app.oauth_exchange($1, $2, $3, $4, $5, $6, $7)",
      [app, keyHash(secret), keyHash(code), form.get("redirect_uri") ?? "", challengeOf(verifier), keyHash(access), keyHash(refresh)]);
  } else if (form.get("grant_type") === "refresh_token") {
    const held = form.get("refresh_token") ?? "";
    if (!looksLikeToken("mrt", held)) { refuse(res, "invalid_grant"); return true; }
    result = await one("SELECT * FROM app.oauth_refresh($1, $2, $3, $4, $5)",
      [app, keyHash(secret), keyHash(held), keyHash(access), keyHash(refresh)]);
  } else {
    refuse(res, "unsupported_grant_type");
    return true;
  }
  if (result.outcome !== "ok") { refuse(res, String(result.outcome)); return true; }
  answer(res, 200, { access_token: access, token_type: "Bearer", expires_in: 900, refresh_token: refresh,
    scope: (result.scopes as string[]).join(" ") });
  return true;
}
