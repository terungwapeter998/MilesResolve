// Authorization-code flow with PKCE (S256) and a confidential client. Endpoints are explicit configuration, never discovered at run
// time, so a provider response cannot redirect the server to an address of its choosing. Secrets and tokens never appear in a
// refusal reason. State and nonce are single-use values the caller stores server-side and passes back to finishLogin.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { verifyIdToken, type Jwk, type OidcVerifyConfig, type Verified } from "./oidc-verify.ts";

export interface OidcClient extends OidcVerifyConfig {
  clientSecret: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  redirectUri: string;
  scopes?: readonly string[];
}
export interface SavedLogin { state: string; nonce: string; codeVerifier: string }
export type FetchFn = (url: string, init: { method: "POST"; headers: Record<string, string>; body: string; signal: AbortSignal; redirect: "error" }) =>
  Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export const TOKEN_TIMEOUT_MS = 5_000;
export const MAX_TOKEN_RESPONSE_BYTES = 65_536;
const random = () => randomBytes(32).toString("base64url");

export function validateClient(c: OidcClient): string | undefined {
  const secure = (u: string) => {
    try {
      const url = new URL(u);
      return url.protocol === "https:" || (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1"));
    } catch {
      return false;
    }
  };
  if (!c.clientId || !c.clientSecret || !c.provider || !c.issuer) return "client id, secret, provider and issuer are required";
  for (const u of [c.issuer, c.authorizationEndpoint, c.tokenEndpoint, c.redirectUri]) if (!secure(u)) return "endpoints must be https (http only for localhost)";
  if (c.redirectUri.includes("*")) return "redirect uri must be exact";
  return undefined;
}

export function startLogin(c: OidcClient, opts: { acrValues?: string } = {}): { url: string; saved: SavedLogin } {
  const problem = validateClient(c);
  if (problem) throw new Error(problem);
  const saved: SavedLogin = { state: random(), nonce: random(), codeVerifier: random() };
  const url = new URL(c.authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", c.clientId);
  url.searchParams.set("redirect_uri", c.redirectUri);
  url.searchParams.set("scope", (c.scopes ?? ["openid"]).join(" "));
  url.searchParams.set("state", saved.state);
  url.searchParams.set("nonce", saved.nonce);
  url.searchParams.set("code_challenge", createHash("sha256").update(saved.codeVerifier).digest("base64url"));
  url.searchParams.set("code_challenge_method", "S256");
  // Signing out here does not end the provider's own session; without this the next person at the screen is let straight in.
  url.searchParams.set("prompt", "login");
  if (opts.acrValues) url.searchParams.set("acr_values", opts.acrValues); // ask the provider for a stronger authentication level
  return { url: url.toString(), saved };
}

const sameText = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function finishLogin(input: {
  client: OidcClient; params: { code?: string; state?: string; error?: string }; saved: SavedLogin;
  fetchFn: FetchFn; keys: () => Promise<readonly Jwk[]>; refreshKeys?: () => Promise<readonly Jwk[]>; now: number;
}): Promise<Verified> {
  const { client, params, saved, fetchFn, keys, refreshKeys, now } = input;
  const fail = (internalReason: string): Verified => ({ ok: false, internalReason });
  if (validateClient(client)) return fail("client misconfigured");
  if (params.error) return fail("provider returned an error");
  if (typeof params.state !== "string" || !sameText(params.state, saved.state)) return fail("state mismatch");
  if (typeof params.code !== "string" || params.code === "" || params.code.length > 2048) return fail("missing code");
  try {
    const body = new URLSearchParams({
      grant_type: "authorization_code", code: params.code, redirect_uri: client.redirectUri,
      client_id: client.clientId, client_secret: client.clientSecret, code_verifier: saved.codeVerifier,
    }).toString();
    const res = await fetchFn(client.tokenEndpoint, {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body, signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS), redirect: "error",
    });
    if (!res.ok) return fail("token endpoint refused the code");
    const text = await res.text();
    if (text.length > MAX_TOKEN_RESPONSE_BYTES) return fail("token response too large");
    const parsed: unknown = JSON.parse(text);
    const idToken = parsed !== null && typeof parsed === "object" ? (parsed as Record<string, unknown>)["id_token"] : undefined;
    if (typeof idToken !== "string") return fail("no id token in response");
    const attempt = (k: readonly Jwk[]) => verifyIdToken({ token: idToken, config: client, keys: k, expectedNonce: saved.nonce, now });
    const first = attempt(await keys());
    // A key id we have not seen may mean the issuer rotated its keys: refresh once (the source rate-limits this) and retry once.
    if (!first.ok && first.internalReason === "unknown key id" && refreshKeys) return attempt(await refreshKeys());
    return first;
  } catch {
    return fail("token exchange failed"); // fail closed, and never echo the cause (it can contain the request)
  }
}
