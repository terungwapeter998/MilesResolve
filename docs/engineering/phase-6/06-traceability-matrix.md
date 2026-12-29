# Phase 6 Traceability Matrix

| Field | Value |
|---|---|
| Document ID | P6-D06 (deliverable D21) |
| Version | 0.1 |
| Status | PROPOSED; independent review pending |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-21 |

Chain: **Requirement → Threat → Architectural control → Module → Implementation → Test → Evidence → Status.**

The requirement ids (`P6-R..`) are this document's own grouping of the Phase 6 brief; they are not ids from the brief. A row is only as strong as its status: a design statement is not proof of implementation, a unit test is not proof of deployed configuration, and a login is not proof of correct authorization.

## Status vocabulary

| Status | Meaning |
|---|---|
| VERIFIED | checked against the real thing (real PostgreSQL, real Keycloak) with a control where one makes sense |
| IMPLEMENTED AND TESTED | code exists and an automated test fails if the control is removed |
| IMPLEMENTED BUT NOT FULLY VERIFIED | code and tests exist, but a named part has not been exercised for real |
| PROPOSED | design only |
| MISSING | required by the brief; nothing exists |
| BLOCKED | needs an owner decision or action |
| NOT TESTED | no evidence either way |

## Evidence commands

All run from the repository root. "DB suites" need a local PostgreSQL 16 and run on Windows only so far.

| Short name | Command | Last result |
|---|---|---|
| UNIT | `npm run verify` (typecheck, 133 unit tests, 15 architecture tests, module boundary check) | 133 pass, 15 pass, 0 violations |
| IDENT | `python security/tests/rls/run_identity_tests.py` (includes the TypeScript check `session_ports_check.mjs` over a real `pg` connection as `mr_identity`) | 88 cases (86 tests, 2 hazards), 0 failed |
| RLS | `python security/tests/rls/run_rls_tests.py` | 47 cases (34 tests, 13 hazards), 0 failed |
| SIGNED | `python security/tests/rls/run_signed_context_tests.py` | 38 cases (36 tests, 2 hazards), 0 failed |
| REG | `python security/tests/rls/run_tenant_registry_tests.py` | 51 cases, 0 failed |
| KC | `node tools/identity/keycloak/e2e.mjs` (needs Docker) | 40 checks, 0 failed |
| KC-TLS | `node tools/identity/keycloak/e2e.mjs --tls` (Docker and openssl) | 42 checks, 0 failed |
| LINT | `python tools/migrations/check_migrations.py`; `python tools/ci/check_workflows.py`; `python security/tools/scan_secrets.py --worktree` | 0 violations; 0 violations; 0 findings in 281 files |

Test names below are the exact case names in `run_identity_tests.py` (shortened with `...`) or the unit test file named.

## 1. Identity authority (brief Gate 5)

| ID | Requirement | Threat | Control | Module / object | Implementation | Test | Evidence | Status |
|---|---|---|---|---|---|---|---|---|
| P6-R01 | A person or service is one stable principal; ids, kind and creation time never change; never deleted | identity swap, orphaned history | immutability trigger, column grants, no delete | `identity.principal` | `libs/identity/sql/001` | "principals are human or service..."; "a principal's id, kind and creation time never change and a principal is never deleted" | IDENT | IMPLEMENTED AND TESTED |
| P6-R02 | Identity is never an address; no email, name or phone in the identity schema | account takeover by changing an email | catalogue check | `identity` schema | 001 | "no email, name or phone column exists in the identity schema" | IDENT | IMPLEMENTED AND TESTED |
| P6-R03 | A provider subject links to exactly one principal; links are immutable; unlinking is final; a disabled person cannot gain a link | subject takeover, duplicate identity | unique `(provider, subject)`, guard trigger | `identity.external_identity` | 001 | "an external subject links to exactly one principal per provider..."; "a link is immutable, unlinking is final..."; "a disabled principal cannot gain a new external identity" | IDENT | IMPLEMENTED AND TESTED |
| P6-R04 | Runtime roles cannot write principals or read external identities; the identity role cannot read tenant data | privilege confusion between login and tenant roles | column grants | roles `mr_app`, `mr_dispatcher`, `mr_platform`, `mr_identity` | 001 | "the runtime, dispatcher and platform roles cannot write principals..."; "the identity role cannot read tenant data, memberships, the registry or signing keys" | IDENT | IMPLEMENTED AND TESTED |
| P6-R05 | A service identity exists with its own kind and no human semantics | agent acting as a person | `kind = 'service'`; delegation accepts only active service members | `identity.principal` | 001, 003 | "a delegation must come from the caller, to an active service member..." | IDENT | IMPLEMENTED AND TESTED (identity only) |
| P6-R06 | Service credentials, rotation and webhook signatures | stolen or long-lived machine secret | none | n/a | none | none | none | MISSING |

## 2. Authentication (brief Gate 6)

| ID | Requirement | Threat | Control | Module / object | Implementation | Test | Evidence | Status |
|---|---|---|---|---|---|---|---|---|
| P6-R10 | Credentials are held by an established provider, not by the platform | home-made credential handling | ADR-010: self-hosted Keycloak with OIDC; the platform stores no credential | `docs/engineering/phase-6/04-adr-010-identity-provider.md` | `application/sign-in-service.ts`, `domain/sign-in.ts` | `sign-in.test.ts`, `sign-in-service.test.ts` | UNIT, KC | IMPLEMENTED AND TESTED |
| P6-R11 | A sign-in is accepted only from a fresh, provider-verified assertion for a linked, active person; it never creates or links a principal; one public refusal text | enumeration, account creation by login | `resolveSignIn`, `GENERIC_REFUSAL` | `domain/sign-in.ts` | same | `sign-in.test.ts`; real database: "an unknown, unlinked or disabled identity gets no session and the generic message" | UNIT, IDENT | IMPLEMENTED AND TESTED |
| P6-R12 | ID token verified strictly: algorithm allow-list (RS256, ES256), key by `kid`, issuer, audience, `azp`, expiry, issued-at, nonce, subject; no `none`, no HMAC with the public key | token forgery, algorithm confusion, replay | `verifyIdToken` on `node:crypto` | `application/oidc-verify.ts` | same | `oidc-verify.test.ts` (signature, nonce, algorithm checks each broken on purpose and caught); real tokens in KC | UNIT, KC, KC-TLS | VERIFIED against a real Keycloak |
| P6-R13 | Authorization-code flow with PKCE S256, single-use state and nonce, exact redirect, explicit endpoints, 5 s timeout, 64 KB cap, no redirects followed, no secret echoed | code interception, login CSRF, SSRF through discovery | `startLogin`, `finishLogin`, `validateClient` | `application/oidc-flow.ts` | same | `oidc-flow.test.ts`; KC: PKCE required, exact redirect, nonce, state, code reuse, wrong client secret | UNIT, KC | VERIFIED against a real Keycloak |
| P6-R14 | Signing keys fetched over HTTPS, cached, bounded, rate limited; one refresh-and-retry on an unknown key id; fail closed when stale too long | key-fetch denial of service, rotation outage | `createJwksSource` | `application/jwks.ts` | same | `jwks.test.ts`; KC: real rotation with the 30 s production gap | UNIT, KC | VERIFIED against a real Keycloak |
| P6-R15 | Sessions: only a digest of the refresh secret stored; rotation is atomic; a replayed token revokes the whole session; idle (30 min) and absolute (8 h, at most 12 h) expiry; disabling a person ends sessions | token theft, replay, race | `identity.refresh_session`, guard trigger | `identity.session` | `libs/identity/sql/002` | "a refresh rotates the token; an old token is a replay..."; "idle and absolute expiry..."; "six concurrent refreshes of one token: exactly one succeeds..."; "disabling a principal revokes all its sessions at once"; "session identity, limits and used hashes are fixed..."; TypeScript over `pg`: "the TypeScript session code ... behaves correctly against the migrated database" | IDENT | IMPLEMENTED AND TESTED |
| P6-R16 | Logout needs the current refresh token; the cookie is always cleared | session fixation, remote logout by id | `signOut` | `application/sign-in-service.ts` | same | `sign-in-service.test.ts`; `http-auth.test.ts` ("refresh rotates the cookie...logout ends the session and always clears") | UNIT | IMPLEMENTED AND TESTED |
| P6-R17 | HTTP surface: HttpOnly, Secure, SameSite cookies; browser-bound single-use login state; exact-origin and JSON-only state changes; body cap; rate limit; bounded stores; fixed error text; fixed post-login address | CSRF, login CSRF, open redirect, flooding, information leak | `createAuthHandler`, `createLimiter`, `createPendingStore` | `infrastructure/http-auth.ts`, `infrastructure/http-guards.ts` | same | `http-auth.test.ts` (origin check, login-cookie binding and cookie clearing each removed and caught) | UNIT | IMPLEMENTED BUT NOT FULLY VERIFIED: loopback server and fakes only; no browser, proxy or load |
| P6-R18 | A level-2 (MFA) assertion is recognized; password-only is not; level 2 can be requested | MFA bypass by a weak claim | levelled Keycloak flow, `acr_values`, `mfaAcrValues` | `application/oidc-verify.ts`, `realm.template.json` | same | KC: OTP user gets `acr="2"`; control without the request gets `acr="1"`; no second factor gets enrolment | KC, KC-TLS | VERIFIED against a real Keycloak |
| P6-R19 | Password policy, lockout, no self-registration, email verification, no implicit or direct grant, no service account | credential attacks | Keycloak realm settings | `tools/identity/keycloak/realm.template.json` | same | KC: policy (12 characters, not the username), lockout with a control, registration, unverified email, disabled user, implicit, direct grant, `client_credentials`, client settings read back | KC, KC-TLS | VERIFIED against a real Keycloak (development and production mode, throwaway certificate) |
| P6-R20 | Credential recovery, MFA enrolment, SMTP delivery, admin MFA and admin exposure, backup and restore | account recovery abuse, admin takeover | deployment settings | Keycloak | none in repository | none | none | NOT TESTED / BLOCKED on deployment |

## 3. Authorization (brief Gate 7)

| ID | Requirement | Threat | Control | Module / object | Implementation | Test | Evidence | Status |
|---|---|---|---|---|---|---|---|---|
| P6-R30 | One deterministic decision, made in the database next to the data; unknown or failing policy never allows | policy failure defaulting to allow | `app.decide`; `decideInDatabase` maps any error to `POLICY_UNAVAILABLE` | `app.decide` | 001, 003 | "the decision allows exactly what the member's roles grant..."; "an unknown permission, a wildcard or a token without a principal is never allowed"; "without a valid token the decision raises"; `database-decision.test.ts` | IDENT, UNIT | IMPLEMENTED AND TESTED |
| P6-R31 | Principal comes only from the signed tenant token; claims cannot be forged or changed by a session setting | claim tampering | HMAC verified before `sub` and `mfa` are read | `app.current_principal`, `app.current_mfa` | 001, 003; `libs/tenant-context/src/token.ts` | "a forged, re-signed or tampered principal claim is rejected"; "the principal comes only from the signed token..."; `token.test.ts`; SIGNED | IDENT, SIGNED, UNIT | IMPLEMENTED AND TESTED |
| P6-R32 | Explicit roles and permissions, no wildcards, and TypeScript equals SQL | role drift, wildcard grant | seeded catalogue, column grants | `identity.permission`, `role`, `role_permission` | 001; `domain/permissions.ts` | "the permission catalogue is exactly the six defined permissions"; "roles map to exactly the permissions documented, with no wildcard"; "no permission code is a wildcard"; `catalogue-parity.test.ts` | IDENT, UNIT | IMPLEMENTED AND TESTED |
| P6-R33 | Membership is separate from role; only an active membership counts; invitation, status and role changes are authorized; no self change; ceilings; revoke is final | privilege escalation, lock-out of an administrator | triggers `membership_authorize`, `role_assignment_authorize` | `app.membership`, `app.role_assignment` | 001, 003 | "inviting a member needs the invite permission..."; "changing a member's status needs..."; "a manager cannot suspend or revoke a member who holds permissions the manager lacks..."; "nobody changes their own membership status..."; "nobody can assign a role to themselves"; "nobody can grant a role carrying a permission they do not hold..."; "nobody can revoke a role that carries a permission they lack"; "a role is held once, revoking ... is immediate and final" | IDENT | IMPLEMENTED AND TESTED |
| P6-R34 | Revocation, disabling and suspension take effect immediately; no stale cache | stale authorization | decision reads live rows | `app.decide` | 001 | "disabling a principal, revoking a role or suspending a membership takes effect on the next statement"; "a suspended tenant stops every decision" | IDENT | IMPLEMENTED AND TESTED at `READ COMMITTED`; see P6-R62 |
| P6-R35 | Sensitive actions (`role.assign`, `role.revoke`, `membership.change_status`) need a level-2 session; the level cannot be added to a token | session downgrade | `requires_mfa`, signed `mfa` claim, `app.require` | `identity.permission`, `app.decide` | 003; `selectTenant` carries assurance | "exactly the role-changing and status-changing permissions need a level-2 session"; "a held sensitive permission is allowed with level 2 and answers step-up..."; "role and status changes are refused with a step-up message..."; "the level-2 claim cannot be added to a token, and only the boolean true counts..."; `tenant-selection.test.ts`; mutation: disabling the check failed 4 tests | IDENT, UNIT | IMPLEMENTED AND TESTED |
| P6-R36 | A tenant token is issued only for an active membership in an active tenant; all refusals look alike | tenant enumeration, token for a non-member | `selectTenant` over ports; HTTP route `POST /auth/tenant` | `application/tenant-selection.ts` | same | `tenant-selection.test.ts`; `http-auth.test.ts` | UNIT | IMPLEMENTED BUT NOT FULLY VERIFIED: **no database implementation of `tenantState` and `membershipStatus` exists** (design decision pending, risk R12) |
| P6-R37 | Business data has a decision gate | cross-user reads inside a tenant | none yet | Phase 7 | none | none | none | BLOCKED on Phase 7 (R9) |

## 4. Tenant access (brief Gates 2 and 8)

| ID | Requirement | Threat | Control | Module / object | Implementation | Test | Evidence | Status |
|---|---|---|---|---|---|---|---|---|
| P6-R40 | Phase 5 isolation is not weakened; identity data and events obey it | cross-tenant read or write | forced row security, signed token, tenant predicate on every `app` table | all `app.*` tables | Phase 5 migrations; 001, 003 | RLS, SIGNED, REG unchanged and passing; "a principal's authority in one tenant gives nothing in another"; "an administrator of one tenant cannot invite into or change memberships of another"; "migrated schema keeps: rls enabled, forced and with a policy on every tenant table" | RLS, SIGNED, REG, IDENT | IMPLEMENTED AND TESTED (PostgreSQL 16.6 on Windows only) |
| P6-R41 | Only the audited, narrow definer functions exist; no privileged login role | privilege bypass | allow-list test | database catalogue | 001, 003 | "migrated schema: security definer functions are exactly the four allow-listed ones"; "no login or runtime role has a privilege attribute or role membership" | IDENT | IMPLEMENTED AND TESTED |

## 5. Privileged access (brief Gate 9)

| ID | Requirement | Threat | Control | Module / object | Implementation | Test | Evidence | Status |
|---|---|---|---|---|---|---|---|---|
| P6-R50 | Operator access is a request with a reason, one tenant, explicit permissions, approved by a different person, time-limited (8 h), stopped by revocation or expiry | permanent or self-approved access | check constraints, guard trigger | `identity.privileged_grant` | 002, 003 | "an operator gets nothing from a request..."; "nobody approves their own request..."; "a request needs a real reason..."; "a revoked grant stops on the next statement..." | IDENT | IMPLEMENTED AND TESTED |
| P6-R51 | Only designated people may request and approve | anyone asking for access | `identity.platform_role` roles `operator`, `grant_approver` | `identity.platform_role` | 003 | "only active humans hold platform roles..."; "revoking the operator role stops an already approved grant on the next statement" | IDENT | IMPLEMENTED AND TESTED |
| P6-R52 | Break-glass: active at once, at most one hour, no approver, a review always owed | unreviewed emergency access | check constraints | `identity.privileged_grant` | 002 | "break-glass is active at once, capped at one hour, always owes a review, and has no approver" | IDENT | IMPLEMENTED BUT NOT FULLY VERIFIED: the review is recorded but nothing notifies or enforces it (R13) |
| P6-R53 | A grant cannot be used to take roles or lock out administrators; operator actions carry the operator's id; using a grant needs level 2 | operator escalation | decision order and step-up | `app.decide` | 002, 003 | "a grant cannot be used to take roles or lock out administrators..."; "using a privileged grant needs a level-2 session..." | IDENT | IMPLEMENTED AND TESTED |
| P6-R54 | Support access, tenant-administrator separation from operators, and an operator tenant-token path | operators with no safe route | none | n/a | none | none | none | MISSING (R9) |

## 6. Machine and AI identity (brief Gate 10)

| ID | Requirement | Threat | Control | Module / object | Implementation | Test | Evidence | Status |
|---|---|---|---|---|---|---|---|---|
| P6-R60 | An agent acts only inside what its initiator holds now; narrow-only; at most an hour; revocable; one tenant; sensitive permissions never delegable; no onward delegation; ends when the initiator is suspended or disabled | agent privilege expansion, confused deputy | `app.delegation`, `app.decide` delegation branch | `app.delegation` | 003; `domain/delegation.ts` | "a delegated agent acts inside its scope only, without level 2..."; "a delegation must come from the caller, to an active service member..."; "an agent's access ends the moment its initiator loses the permission..."; mutation: ignoring the initiator's permission failed the test | IDENT, UNIT | IMPLEMENTED AND TESTED at the database; no agent runtime exists |
| P6-R61 | AI output never authorizes anything | AI granting itself permissions | structural: the decision's inputs are database rows and the signed token only; no AI code is in the repository | `app.decide` | 001, 003 | "the principal comes only from the signed token; a session setting changes nothing" | IDENT | IMPLEMENTED BY CONSTRUCTION; no AI component exists to test against |

## 7. Database integrity (brief Gate 11) and concurrency

| ID | Requirement | Threat | Control | Module / object | Implementation | Test | Evidence | Status |
|---|---|---|---|---|---|---|---|---|
| P6-R70 | Foreign keys carry the tenant where the table is tenant-owned; the two exceptions are global catalogues | cross-tenant references | composite keys | `app.*` | 001, 003 | "the two foreign keys without tenant_id point at global catalogues in the identity schema, not at tenant data"; "the only policy that is not the plain tenant predicate is the event read gate..." | IDENT | IMPLEMENTED AND TESTED |
| P6-R71 | Concurrent identical role assignments produce one; concurrent refreshes produce one success | races | unique constraints, atomic function | `app.role_assignment`, `identity.refresh_session` | 001, 002 | "six concurrent identical role assignments produce exactly one"; "six concurrent refreshes of one token..." | IDENT | IMPLEMENTED AND TESTED |
| P6-R62 | Decisions are correct under the isolation level used | stale snapshot | runtime code stays at `READ COMMITTED` | `withTenant` | n/a | HAZARD "at REPEATABLE READ a revoked role keeps working until the transaction ends"; "a transaction that has already set its tenant token ... cannot then raise its isolation level" | IDENT | IMPLEMENTED BUT NOT FULLY VERIFIED: a documented hazard, not a control; real PgBouncer untested |

## 8. Audit evidence (brief Gate 12)

| ID | Requirement | Threat | Control | Module / object | Implementation | Test | Evidence | Status |
|---|---|---|---|---|---|---|---|---|
| P6-R80 | Membership, role and delegation changes record an event naming the actor (and who an agent acted for), in the same transaction; no change without its event | silent privilege change | audit triggers, a definer callable only from a trigger | `app.security_event` | 001, 003 | "each successful membership or role change records one event naming the actor and the subject, in the same transaction"; "if the event cannot be written the action does not happen"; delegation event test | IDENT | IMPLEMENTED AND TESTED |
| P6-R81 | Events cannot be altered or deleted, even by a superuser; only holders of `security_event.read` see them, and only their own tenant's | evidence tampering | append-only triggers, column and row policy | `app.security_event` | 001 | "events are append-only even for a superuser"; "only a holder of the read permission sees events..."; "the runtime role cannot write, change, delete or truncate events..." | IDENT | IMPLEMENTED AND TESTED |
| P6-R82 | Denied attempts are recorded | probing | `identity_audit.record_denial` called by the application after a refusal; once a minute per person, permission and outcome | `app.security_event` | 003; `recordDenial` | "a caller can record its own denial once a minute per kind..."; unit test of `recordDenial`; HAZARD "denied attempts leave no event: a rolled-back statement cannot keep its own audit row" documents why it is caller-driven | IDENT, UNIT | IMPLEMENTED BUT NOT FULLY VERIFIED: nothing in the application calls it yet; absence of an event proves nothing |
| P6-R83 | Changes outside the runtime role (first administrator, repairs) are logged | unaudited privileged repair | trigger writing `identity.admin_change` | `identity.admin_change` | 003 | "changes made by the owner or a superuser are logged with the database user; runtime changes are not; the log is append only" | IDENT | IMPLEMENTED AND TESTED (names a database user, not a person) |
| P6-R84 | Sign-in, refresh, logout, session replay and privileged-grant lifecycle events | unnoticed account takeover | none | n/a | none | none | none | MISSING (R13) |

## 9. Reliability, performance, governance (brief Gates 13 to 17)

| ID | Requirement | Threat | Control | Module / object | Implementation | Test | Evidence | Status |
|---|---|---|---|---|---|---|---|---|
| P6-R90 | Failure of a security dependency refuses, never allows | fail-open | every port wrapped to refuse | decision client, sign-in, selection, key source, HTTP | `api/index.ts`, `application/*`, `infrastructure/*` | "a thrown error ... is never an ALLOW"; "a database that cannot be reached refuses sign-in and refresh instead of failing open"; "a failing dependency refuses rather than minting"; HTTP "a failing dependency answers a fixed error with no detail" | UNIT, IDENT | IMPLEMENTED AND TESTED; a real Keycloak outage and a database failover were not staged |
| P6-R91 | Measured performance and capacity | unknown limits | none | n/a | none | none | none | NOT TESTED (no benchmark was run) |
| P6-R92 | Machine-checked quality gates | regressions, secrets, unpinned actions | migration linter, secret scanner, workflow policy, architecture checker | `tools/` | existing | LINT; UNIT architecture tests | LINT | IMPLEMENTED AND TESTED |
| P6-R93 | The suites run on a different machine and operating system | "works on my machine" | CI jobs in `.github/workflows/security.yml` (`tenant-isolation`, `identity-provider`, `verify`) | CI | workflow | none yet | none | NOT TESTED: never run on GitHub or Linux; `main` is unprotected |
| P6-R94 | Independent review of the design and code | author blind spots | none | n/a | none | an automated security review found two real defects (a manager could lock out an administrator; role revocation had no ceiling) and some false positives; no human has reviewed the work | none | BLOCKED on the owner |

## Coverage summary

| Status | Rows |
|---|---|
| VERIFIED against a real component | 5 |
| IMPLEMENTED AND TESTED | 28 |
| IMPLEMENTED BUT NOT FULLY VERIFIED (including "by construction") | 6 |
| MISSING, BLOCKED or NOT TESTED | 8 |
| Total | 47 |

The counts were taken from the rows above by a script, for orientation only. "IMPLEMENTED AND TESTED" means a test fails when the control is removed; it does not mean the control has been reviewed by another person, run on Linux, or deployed.
