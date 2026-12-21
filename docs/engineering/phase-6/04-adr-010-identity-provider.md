# ADR-010 Identity Provider: Self-hosted Keycloak with OpenID Connect

| Field | Value |
|---|---|
| Document ID | P6-D04 |
| Version | 0.1 |
| Status | DECIDED by the owner, 2026-12-21; independent review pending (Gate 18) |
| Authoring responsibility | AI engineering agent (Claude), for independent review |
| Created | 2026-12-21 |

## 1. Decision

Use **self-hosted Keycloak** as the identity provider, speaking **OpenID Connect** (authorization code with PKCE S256, confidential client). SAML federation is added later, inside Keycloak, when an enterprise tenant needs it; the platform does not change. The owner approved this on condition that the owner can operate it.

**Why:** the tenant tests assume jurisdiction `NG` and region `ng-lagos-1`, so identity data must stay where we choose to run it; OIDC and SAML are open standards (exit is cheap because the platform keeps its own principal ids and stores only a provider name and subject, `identity.external_identity`); MFA, passkeys and federation are built in, which respects "no hand-built authentication"; there is no per-user fee.

**Rejected:** a managed service (residency in Nigeria unconfirmed, cost grows per user; still the fallback if nobody can operate Keycloak); a library inside the application (conflicts with "no hand-built authentication"); building passwords and MFA ourselves (same).

**Cost accepted:** the owner operates Keycloak: patching, backups, high availability, signing-key rotation, outage handling. A Keycloak outage blocks new sign-ins (existing sessions keep working until they expire, because sessions live in our database).

## 2. Verification without a dependency

ID tokens are verified with `node:crypto` in `modules/identity-access/application/oidc-verify.ts`. No package, no install script (`.npmrc` `ignore-scripts=true` stays). Verification is strict: the algorithm is chosen from our allow-list (RS256, ES256), never from the token; `none`, HMAC and unlisted algorithms are refused; the key is found by `kid` in the issuer's key set and must match the algorithm and be at least 2048-bit RSA or P-256; issuer, audience, authorized party, expiry (30 s skew), issue time, nonce and subject are all checked; oversized or malformed input is refused. This is narrow, standard-primitive code, not a custom cryptographic algorithm. Replacing it with a maintained library such as `jose` stays possible behind the same function if the owner prefers a dependency.

## 3. What Keycloak must be configured to do (the platform depends on these)

| # | Setting | Why |
|---|---|---|
| 1 | One realm; one confidential OIDC client for the web application | the audience we check |
| 2 | Standard flow only; implicit, direct access grants and service accounts off on that client | no password or token shortcuts |
| 3 | PKCE required, method S256 | code interception |
| 4 | Valid redirect URI: the exact callback URL, no wildcards | open redirect and code theft |
| 5 | Realm issuer URL fixed and equal to `OidcClient.issuer`; access over HTTPS only | issuer check |
| 6 | Signing keys RS256 or ES256 (P-256); rotation scheduled; old key kept until tokens signed with it expire | key set matches the allow-list |
| 7 | ID token lifetime 5 minutes or less | freshness check in the platform is 300 s |
| 8 | MFA required for platform operators and tenant administrators; `amr` claim emitted (`otp`, `hwk` or `mfa`) | the platform treats only these as a second factor |
| 9 | Brute-force detection on; password policy and breached-password checks on | credential attacks (platform has no login endpoint of its own) |
| 10 | Self-registration off; accounts are created by invitation | an account must be linked to a principal by an explicit act |
| 11 | Email verification required; email is never used as the identity | the subject (`sub`) is the identity |
| 12 | Admin console not on the public internet; admin accounts need MFA | administrative compromise |
| 13 | Database backups and a tested restore for Keycloak | recovery |

## 4. Implemented and tested (all with generated keys and fake HTTP; no real Keycloak was involved)

| Piece | Where | Tests |
|---|---|---|
| ID token verification | `application/oidc-verify.ts` | `oidc-verify.test.ts` (11 cases; signature, nonce and algorithm checks were disabled one at a time and each was caught) |
| Login start (PKCE, state, nonce) and callback (state check, code exchange, 5 s timeout, 64 KB cap, no redirects, no echo of secrets) | `application/oidc-flow.ts` | `oidc-flow.test.ts` (6 cases) |
| Session creation and refresh over ports; only digests stored; one generic refusal message | `application/sign-in-service.ts` | `sign-in-service.test.ts` (6 cases) |

## 5. Not implemented

- No run against a real Keycloak (UNKNOWN: realm settings, `amr` output and key rotation have never been exercised).
- Fetching and caching the issuer's key set: `finishLogin` takes the keys as an input; the HTTPS fetch with a cache and a limited refresh on an unknown `kid` is not written.
- SQL-backed implementations of `SignInPorts` (the statements exist in migration 002 and the database tests; no TypeScript repository calls them, so this path is not integration-tested).
- HTTP routes, cookies, CSRF protection, rate limiting; logout and back-channel logout; the explicit identity-linking and invitation-acceptance flows; SAML.
- Provisioning Keycloak itself (infrastructure, owner-operated).
