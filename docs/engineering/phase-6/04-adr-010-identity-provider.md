# ADR-010 Identity Provider: Self-hosted Keycloak with OpenID Connect

| Field | Value |
|---|---|
| Document ID | P6-D04 |
| Version | 0.1 |
| Status | DECIDED by the owner, 2026-12-21; exercised against a real Keycloak 26.8.1 in Docker (local; development mode over HTTP and production mode over HTTPS with a throwaway certificate; 40 and 42 checks, 0 failed); independent review pending (Gate 18) |
| Authoring responsibility | AI engineering agent (Claude), for independent review |
| Created | 2026-12-21 |

## 1. Decision

Use **self-hosted Keycloak** as the identity provider, speaking **OpenID Connect** (authorization code with PKCE S256, confidential client). SAML federation is added later, inside Keycloak, when an enterprise tenant needs it; the platform does not change. The owner approved this on condition that the owner can operate it.

**Why:** the tenant tests assume jurisdiction `NG` and region `ng-lagos-1`, so identity data must stay where we choose to run it; OIDC and SAML are open standards (exit is cheap because the platform keeps its own principal ids and stores only a provider name and subject, `identity.external_identity`); MFA, passkeys and federation are built in, which respects "no hand-built authentication"; there is no per-user fee.

**Rejected:** a managed service (residency in Nigeria unconfirmed, cost grows per user; still the fallback if nobody can operate Keycloak); a library inside the application (conflicts with "no hand-built authentication"); building passwords and MFA ourselves (same).

**Cost accepted:** the owner operates Keycloak: patching, backups, high availability, signing-key rotation, outage handling. A Keycloak outage blocks new sign-ins (existing sessions keep working until they expire, because sessions live in our database).

## 2. Verification without a dependency

ID tokens are verified with `node:crypto` in `modules/identity-access/application/oidc-verify.ts`. No package, no install script (`.npmrc` `ignore-scripts=true` stays). Verification is strict: the algorithm is chosen from our allow-list (RS256, ES256), never from the token; `none`, HMAC and unlisted algorithms are refused; the key is found by `kid` in the issuer's key set and must match the algorithm and be at least 2048-bit RSA or P-256; issuer, audience, authorized party, expiry (30 s skew), issue time, nonce and subject are all checked; oversized or malformed input is refused. This is narrow, standard-primitive code, not a custom cryptographic algorithm. Replacing it with a maintained library such as `jose` stays possible behind the same function if the owner prefers a dependency.

## 3. Keycloak settings the platform depends on, and how each was checked

Realm definition: `tools/identity/keycloak/realm.template.json` (secrets and users are generated per run, never stored). Real-server check: `npm run e2e:keycloak` (needs Docker; pulls `quay.io/keycloak/keycloak:26.8.1`, about 750 MB; not part of CI). Result of the last run: **24 checks, 0 failed.**

| # | Setting | Why | Checked |
|---|---|---|---|
| 1 | One realm, one confidential OIDC client | the audience we verify | VERIFIED: real login and token exchange |
| 2 | Standard flow only: implicit and direct password grant off, service accounts off | no shortcuts | VERIFIED against the real server over HTTP and HTTPS: implicit (`unauthorized_client`), direct grant (HTTP 400), `client_credentials` (HTTP 401 `unauthorized_client`), and the client's stored settings read back through the admin API (confidential, one redirect URI, service accounts off) |
| 3 | PKCE required, S256 | code interception | VERIFIED: a request without a challenge returns `invalid_request`; discovery lists S256 |
| 4 | Exact redirect URI, no wildcards | open redirect | VERIFIED: another path gets an HTTP 400 error page, no redirect |
| 5 | Issuer fixed and equal to `OidcClient.issuer`; HTTPS only | issuer check | VERIFIED: issuer, endpoints and key URL match discovery; the whole suite also ran in production mode over HTTPS (throwaway certificate, `--http-enabled=false`): plain http on the same port is refused. A real certificate chain, hostname and proxy setup are NOT verified |
| 6 | RS256 or ES256 signing keys; scheduled rotation | allow-list | RS256 signature key VERIFIED. Rotation VERIFIED against the real server with the key source at its production defaults: a new key was made active, a token signed by it is refused with the old cache (unknown key id), accepted after one refresh-and-retry, and the refreshed set holds both keys. Scheduled rotation policy and retiring a compromised key are NOT exercised |
| 7 | ID token lifetime 5 minutes or less | platform freshness window is 300 s | VERIFIED: measured `exp - iat` = 300 |
| 8 | Multi-factor expressed as a level: browser flow `mr-browser` with level 1 (password) and level 2 (one-time code); the platform requests `acr_values=2` and configures `mfaAcrValues: ["2"]` | see finding F1 | VERIFIED: OTP user asking for level 2 gets `acr="2"` and is treated as multi-factor; same user not asking gets `acr="1"` and is not; a user with no second factor asking for level 2 gets no code. **Who must be asked for level 2 is a platform policy that is not wired** |
| 9 | Brute-force detection on; password policy `length(12) and notUsername` | credential attacks | lockout VERIFIED with a control; the password policy VERIFIED through the admin API: 7 characters refused, a password equal to the username refused, a 19-character password accepted |
| 10 | Self-registration off | accounts need an explicit link | VERIFIED: no registration link or form |
| 11 | Email verification required; email is never the identity | `sub` is the identity | VERIFIED: the subject is a Keycloak user id; a user whose email is not verified is sent to the required-action step and gets no code; a disabled user gets no code. Mail delivery (SMTP) is NOT configured or tested |
| 12 | Admin console off the public internet; admin accounts need MFA | admin compromise | PARTLY VERIFIED: the admin API refuses no token, a forged token and a platform user's ID token. Network exposure of the console, and MFA for admin accounts, are deployment settings NOT verified here |
| 13 | Database backups and a tested restore | recovery | NOT VERIFIED (the test instance uses its built-in development database) |

## 4. Findings from the real run

**F1 (important, fixed).** Keycloak does not emit an `amr` claim by default, and a completed one-time-code login still reports `acr="1"`. The earlier assumption "`amr` is emitted" was wrong: with the default flow every real login would have been treated as password-only, so multi-factor assurance could never be established. Fix: the realm uses a levelled browser flow; the platform can request a level (`startLogin(client, { acrValues: "2" })`) and treats configured `acr` values as multi-factor (`mfaAcrValues`, empty by default, so an unconfigured level means nothing). Unit tests cover the mapping; the real run covers the flow.

**F2.** The realm settings above are only proven against a development-mode instance (HTTP, embedded database, single node). Nothing was tested about production hardening, high availability, hostname and proxy settings, or admin exposure.

## 5. Implemented and tested

| Piece | Where | Tests |
|---|---|---|
| ID token verification (algorithm allow-list, key by `kid`, issuer, audience, expiry, nonce, subject; `amr` or configured `acr` for multi-factor) | `application/oidc-verify.ts` | `oidc-verify.test.ts` (12 cases); signature, nonce and algorithm checks were each disabled in turn and each was caught; and against real tokens in the e2e run |
| Login start (PKCE, state, nonce, optional level) and callback (state check, code exchange, 5 s timeout, 64 KB cap, no redirects, no echo of secrets, one refresh-and-retry on an unknown key id) | `application/oidc-flow.ts` | `oidc-flow.test.ts`, `jwks.test.ts`, e2e |
| Signing-key fetch and cache (https only, size and key-count caps, shared in-flight request, rate-limited refresh, bounded stale use, fail closed) | `application/jwks.ts` | `jwks.test.ts` (7 cases); the real key set loads in the e2e run |
| Session creation, refresh and logout over ports; only digests stored; logout needs the current refresh token | `application/sign-in-service.ts` | `sign-in-service.test.ts` |
| SQL-backed ports (constant parameterised statements; five-status allow-list for rotation; any unexpected row shape is an error) and the connection pool (timeouts, credentials supplied by the caller) | `infrastructure/pg-session-ports.ts`, `infrastructure/pg-pool.ts` | `pg-session-ports.test.ts` (5 cases with a fake driver) and `security/tests/rls/session_ports_check.mjs` (11 checks over a real connection as `mr_identity`, run inside the identity database suite and therefore in CI). Logout-token and replay-status handling were each broken on purpose and the real-database test caught both |

## 6. Dependency added: `pg` 8.23.1

Approved by the owner 2026-12-21. Exact version, MIT licence, published 2026-09-30; with `@types/pg` 8.23.1 as a development dependency. It brings 14 packages in total, none declares an install script, `npm audit` reported 0 vulnerabilities at install, and the optional native driver (`pg-native`) is not installed. `.npmrc` `ignore-scripts=true` and `save-exact=true` stand; CI installs with `npm ci --ignore-scripts`. Used only under `modules/identity-access/infrastructure`; the domain layer is still forbidden to import it.

## 7. Not implemented

- Back-channel logout (Keycloak telling the platform that a session ended there); the explicit identity-linking and invitation-acceptance flows (an owner decision on how a person proves they were invited is pending); SAML.
- Cookies, CSRF, rate limiting and the sign-in routes now exist (`infrastructure/http-auth.ts`, tested with fakes and a loopback server). They have not run behind a real reverse proxy or in a browser. The rate limiter and pending-login store are in memory and per process; more than one server instance needs a shared store.
- The platform policy that decides when a user must be asked for level 2. The database now refuses sensitive actions without it (`REQUIRE_STEP_UP`), and `/auth/login` can ask Keycloak for it (`loginAcr`), but nothing yet sends a user back to log in again at level 2 when they are refused.
- Looking up tenant state and membership for the real tenant-selection step (the ports exist; no database implementation). Membership rows are tenant-scoped, so this needs a narrow definer function or role, which touches Phase 5 and is recorded as an open decision.
- The Keycloak run is in CI (`identity-provider` job, both modes) but has never run on GitHub or Linux. The image is referenced by tag 26.8.1, not by digest; pin a digest before relying on it.
- The pinned image is 26.8.1 (published 2026-10-31, chosen as the newest release at least two weeks old). A production deployment should use the then-current patch release after reading its security notes.
