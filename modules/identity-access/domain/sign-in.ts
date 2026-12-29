// Provider-neutral sign-in. A provider (OIDC, SAML, passkey, a fake in tests) proves who authenticated by returning a
// VerifiedAssertion; this file decides what the platform does with it. Nothing here creates or links a principal: linking
// is a separate, explicit act (identity.external_identity), never a side effect of signing in and never based on an email.
export interface VerifiedAssertion {
  provider: string;        // matches identity.external_identity.provider
  subject: string;         // the provider's stable subject id, never an email address
  authenticatedAt: number; // seconds since epoch, as stated by the provider
  mfa: boolean;            // the provider asserts a second factor was used
}
export interface LinkedIdentity { principalId: string; linkState: string; principalState: string }

export const MAX_ASSERTION_AGE_SECONDS = 300;
export const MAX_FUTURE_SKEW_SECONDS = 60;
export const GENERIC_REFUSAL = "sign-in failed"; // the only text a caller may show: it never reveals which check failed

export type SignInResult =
  | { kind: "AUTHENTICATED"; principalId: string; assurance: "password" | "mfa" }
  | { kind: "REFUSED"; internalReason: string; publicMessage: typeof GENERIC_REFUSAL };

const refuse = (internalReason: string): SignInResult => ({ kind: "REFUSED", internalReason, publicMessage: GENERIC_REFUSAL });

export function resolveSignIn(input: { assertion: VerifiedAssertion; link: LinkedIdentity | undefined; now: number }): SignInResult {
  const { assertion: a, link, now } = input;
  if (!a.provider || !a.subject) return refuse("assertion has no provider or subject");
  if (!Number.isFinite(a.authenticatedAt) || a.authenticatedAt > now + MAX_FUTURE_SKEW_SECONDS) return refuse("assertion time is invalid");
  if (now - a.authenticatedAt > MAX_ASSERTION_AGE_SECONDS) return refuse("assertion is stale");
  if (link === undefined) return refuse("identity is not linked to a principal");
  if (link.linkState !== "active") return refuse("external identity is unlinked");
  if (link.principalState !== "active") return refuse("principal is disabled");
  return { kind: "AUTHENTICATED", principalId: link.principalId, assurance: a.mfa ? "mfa" : "password" };
}
