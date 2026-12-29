# Phase 6 Architecture Decisions, Module Map, Risks and Status

| Field | Value |
|---|---|
| Document ID | P6-D03 (covers D05, D06, D07, D10, D11, D13, D21, D22 in part) |
| Version | 0.1 |
| Status | PROPOSED; superseded for the overall assessment by document 08 |
| Approval status | Not approved; independent review pending (Gate 18) |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-21 |

Every section says what is **IMPLEMENTED AND TESTED** and what is **DESIGN ONLY**. Nothing marked design has code behind it.

## 1. Decisions

**ADR-P6-01 Modular monolith, one module for identity and access.** One deployable. The sixteen candidate modules of the brief are not sixteen packages: a single module `modules/identity-access` holds the BC-02 access decision, and ADR-023 keeps business-action authorization in BC-09. Dependencies are enforced by `tools/architecture/check-deps.mjs` against `architecture/module-map.json` (rules FF-00, FF-01, FF-02, FF-06): other modules may import only `modules/identity-access/api`; `domain/` may not import I/O. No network boundary is introduced. Extraction would need a new ADR with a measured reason. *Implemented and tested (15 checker tests, `check:arch`: 1 module, 0 violations).*

**ADR-P6-02 Technology: retain TypeScript and PostgreSQL, add nothing.** Evidence: TypeScript is the only approved language (I-F13); the only dependencies are `typescript` and `@types/node`; `.npmrc` sets `ignore-scripts=true`; Node 24 `node:crypto` provides Argon2id, `timingSafeEqual`, HMAC and HKDF with no install step (I-F10, availability only, no benchmark). Rejected: a second language for authentication (no evidence of need), a policy engine such as OPA or Cedar (six permissions and three roles do not justify a runtime or a new language; revisit when conditions outgrow a table), a native Argon2 addon (conflicts with `ignore-scripts`). **Decided 2026-12-21:** self-hosted Keycloak with OpenID Connect (see `04-adr-010-identity-provider.md`); the constraint "no hand-built authentication" stands, and ID tokens are verified with `node:crypto`, adding no dependency. *Decision only.*

**ADR-P6-03 Authorization model: RBAC enforced in the database, with fixed conditions layered in code.** Roles are fixed sets of explicit permissions (`identity.role_permission`), assigned per membership inside a tenant (`app.role_assignment`). Membership is separate from role; a principal is separate from both. Decisions are made by `app.decide(permission)` and are one of ALLOW, DENY, INVALID_PRINCIPAL, POLICY_UNAVAILABLE; unknown input never allows. The TypeScript `evaluate` adds REQUIRE_APPROVAL, REQUIRE_STEP_UP, INSUFFICIENT_CONTEXT and works from supplied facts; the database is the authority at run time and `decideInDatabase` fails closed. ABAC and ReBAC were rejected for now: no resource model exists until Phase 7, so resource-level rules have nothing to attach to. *Database decision, role ceilings and TypeScript evaluator: implemented and tested.*

**ADR-P6-04 Principal travels in the signed tenant token.** The existing HMAC token gains an optional `sub` (lowercase UUID). The database reads it only after verifying the token for an active tenant, so a client cannot name a principal any other way. Revocation takes effect on the next statement because the decision reads live rows, not token claims. Without `sub`, every decision is INVALID_PRINCIPAL. *Implemented and tested.*

## 2. Module map (implemented)

| Path | Role | May import |
|---|---|---|
| `modules/identity-access/api` | the only public surface | its own domain; `libs/*` (shared) |
| `modules/identity-access/domain` | permissions and roles, evaluator, delegation, privileged grants; pure | itself only; no I/O packages |
| `modules/identity-access/application` | tenant selection, ID-token verification, login flow, signing-key source, sign-in service (all over ports) | its own domain; `node:crypto` |
| `modules/identity-access/infrastructure` | `pg` ports and pool, the HTTP handler, rate limiter, pending-login store | its own domain and application; `pg`, `node:http` |
| `libs/identity/sql` | migration owning schema `identity`, `app.role_assignment`, `app.security_event`, `app.decide`, authorization and audit triggers | database |
| `libs/tenant-context` | tenant token and `withTenant` (Phase 5) | none |

Data ownership: only the identity migration touches `identity.*`, role assignments and security events; the runtime role `mr_app` has column-level grants only; `mr_identity` (principal administration) cannot read tenant data, memberships, the registry or signing keys.

## 3. Status against the brief

| Area | Status | Evidence |
|---|---|---|
| Principal and external-identity model; immutable ids; no delete | IMPLEMENTED | `run_identity_tests.py` |
| Membership separate from role; changes authorized; no self change; ceiling on status changes | IMPLEMENTED | same; ceiling added after the automated review of commit `5190e4a` |
| Role assignment: no self-assignment, cannot exceed granter, revoke is final, concurrent duplicates yield one | IMPLEMENTED | same |
| Disabled principal, suspended membership or tenant stops access at the next statement | IMPLEMENTED (`READ COMMITTED` only) | same |
| Security events: append only (even for a superuser), same transaction as the change, actor from the token | IMPLEMENTED for membership and role changes | same |
| Denied attempts recorded | **IMPLEMENTED BUT NOT FULLY VERIFIED**: `identity_audit.record_denial` (a fourth definer) records the caller's own denial, once a minute per kind; the application must call it after a refusal (`recordDenial`) and nothing does yet. A refused statement still cannot record itself (HAZARD case) | `run_identity_tests.py` |
| Delegation for agents: subset of initiator at creation, rechecked at use, expiry, revocation, tenant-bound, never for sensitive permissions, no onward delegation | IMPLEMENTED AND TESTED at the database (`app.delegation`, migration 003); the event names the agent and who it acted for; **no agent runtime or service credential exists** | `run_identity_tests.py`, `delegation.test.ts` |
| Privileged grants: reason, single tenant, no wildcard, different approver, capped window, break-glass with review owed | IMPLEMENTED as logic (`privileged.test.ts`) and **persisted and enforced** in `identity.privileged_grant`; `app.decide` honours an active grant; approval and revocation are stamped by the database and final; a grant cannot be used to assign roles or lock out administrators; the operator's own id is the recorded actor. **No platform role catalogue (who may approve is not enforced beyond approver differs from requester); no token-issuance path for operators** | migration 002; `run_identity_tests.py` |
| Sign-in decision from a provider-verified assertion: fresh, linked, active only; never creates or links a principal; one public refusal message | IMPLEMENTED AND TESTED, wired to the Keycloak adapter and the database ports | `sign-in.test.ts`, `sign-in-service.test.ts`, identity suite |
| Session rules: idle and absolute expiry, hashed refresh token, rotation, replay revokes the session | IMPLEMENTED as logic (`session.test.ts`), **persisted** in `identity.session` with atomic rotation in `identity.refresh_session`, and **called from TypeScript over a real `pg` connection as the identity role** (sign-in, refresh, logout; eight concurrent refreshes give exactly one success; disabling a principal ends its sessions at once). **No cookie or transport, no device listing, no administrative or credential-change revocation of all sessions** | migration 002; `run_identity_tests.py` |
| Tenant selection: token minted only for an active membership in an active tenant; uniform refusal; carries the session's assurance (`mfa`); fails closed | IMPLEMENTED against ports and exposed as `POST /auth/tenant`; **the database lookup of tenant state and membership is not built** (R12) | `tenant-selection.test.ts`, `http-auth.test.ts` |
| OIDC provider adapter: strict ID-token verification, PKCE login start and callback, signing-key fetch and cache, session open and refresh over ports | IMPLEMENTED and **exercised against a real Keycloak 26.8.1**: 40 checks over HTTP (development mode) and 42 over HTTPS (production mode, throwaway certificate), 0 failed, including real key rotation, password policy, unverified email, service accounts and the admin API | `e2e.mjs`, `oidc-*.test.ts`, `jwks.test.ts` |
| Passwords, MFA enrolment and recovery | **Delegated to Keycloak** by decision; the platform holds no credentials. Password policy, lockout and enrolment redirect verified on a real server; recovery, SMTP, admin MFA and backups are not | |
| Cookies, CSRF, rate limiting, logout | IMPLEMENTED BUT NOT FULLY VERIFIED: `infrastructure/http-auth.ts` (five routes), tested with a loopback server and fakes only. SAML, back-channel logout and the identity-linking and invitation flows are **NOT STARTED** | `http-auth.test.ts` |
| Service identities and credentials, webhook signatures | **NOT STARTED** | |
| Invitation acceptance flow, permission cache | **NOT STARTED** (no cache exists; decisions read live rows) | |
| API authorization matrix | The five sign-in routes are mapped in document 07; **no business endpoint exists**, so no business route can be mapped, and no check yet fails when a route lacks an entry | |
| Production readiness | **NOT CLAIMED** | |

## 4. Threat and control summary (subset that has code)

| Threat | Control | Test |
|---|---|---|
| Role self-assignment, privilege escalation | decision plus granter-ceiling trigger; granter written by the database | "nobody can assign a role to themselves", "...exceeds granter" |
| Manager locks out an administrator | status-change ceiling | "a manager cannot suspend or revoke a member who holds permissions the manager lacks" |
| Tenant ID or IDOR manipulation | forced row security and signed token (Phase 5); decision is per tenant | "a principal's authority in one tenant gives nothing in another" |
| Forged or altered principal claim | HMAC verified before `sub` is read; non-UUID `sub` rejected | `token.test.ts`, signed-context suite |
| Stale authorization | no cache; live rows each statement | "disabling a principal ... takes effect on the next statement" |
| Audit tampering | append-only triggers, recorder callable only from a trigger | "events are append-only even for a superuser" |
| Agent privilege expansion | scope subset and recheck at use | `delegation.test.ts` |
| Permanent or self-approved operator access | capped window, different approver | `privileged.test.ts` |
| Policy failure defaulting to allow | unknown state returns POLICY_UNAVAILABLE; client maps any error to it | `decision.test.ts`, `database-decision.test.ts` |

Controls added since this table was first written (see the traceability matrix, document 06, for tests): step-up for sensitive actions (signed `mfa` claim, `REQUIRE_STEP_UP`); strict ID-token verification, PKCE, state and nonce (credential and OAuth threats); hashed rotating sessions with replay revocation (token theft, replay); origin checks, single-use browser-bound login state and a fixed return address (CSRF, login CSRF, open redirect); uniform refusal text (enumeration); bounded rate limiter and stores (flooding); persisted delegations (agent expansion).

Threats with **no control yet**: service-credential theft or reuse (no service credentials exist), impersonation by operators (no operator or support route exists), unaudited sign-in anomalies (no sign-in events), and denial of service beyond the per-process limiter.

## 5. Residual risks

| ID | Risk | Owner | Note |
|---|---|---|---|
| R1 | Keycloak is verified against a real server in development mode (HTTP) and production mode (HTTPS, throwaway certificate). Not verified: a real certificate chain and proxy, SMTP, admin console exposure, admin MFA, backup and restore. Keycloak emits no `amr` by default, so multi-factor depends on the levelled flow and `mfaAcrValues` (doc 04) | Owner | partly mitigated |
| R2 | Denied attempts are recorded only if the application reports them (`recordDenial`); nothing calls it yet; one event per person, permission and outcome per minute | Phase 6 follow-up | mitigated at the database, open in the application |
| R3 | The first tenant administrator is created by the owner role; the change is now logged in `identity.admin_change` (a database user, not a person) | Owner | mitigated |
| R4 | Suites have only run on Windows with PostgreSQL 16.6; never on GitHub or Linux; `main` unprotected. The CI jobs (`tenant-isolation`, `identity-provider`, `verify`) have never run | Owner | Gate 18 |
| R5 | `REPEATABLE READ` is a documented hazard (a revoked role keeps working until the transaction ends); runtime code must stay at `READ COMMITTED`; real PgBouncer behavior untested | Phase 6 follow-up | |
| R6 | Privileged grants, delegations and sessions are enforced by the database and tested; nothing outside the tests calls the grant and delegation tables | Phase 6 follow-up | |
| R7 | No independent review of any Phase 6 work; the automated review found two real defects, now fixed | Owner | |
| R8 | The migrations were edited in place after commit because they have never been deployed; once any environment applies them, changes must be new migrations | Engineering | |
| R9 | Business data has no decision gate (Phase 7): a tenant token alone still reads tenant rows under row security, for up to 60 seconds after a person is disabled. No operator route mints a tenant token | Phase 7 | |
| R10 | `identity.refresh_session` compares hashes with ordinary equality | Engineering | digests of 256-bit random values |
| R11 | Self-hosted identity provider: an outage blocks new sign-ins, and patching, backup and key rotation are the owner's | Owner | accepted with the decision |
| R12 | Tenant selection has no database implementation of tenant state and membership lookup. Membership rows need a tenant token to be read, so a narrow definer function or role is needed; this touches Phase 5 | Owner decision | **BLOCKING end to end sign-in** |
| R13 | Sign-in, refresh, logout, replay detection and the privileged-grant lifecycle are not audited; break-glass reviews are recorded but not announced or enforced | Phase 6 follow-up | |
| R14 | An invitee cannot accept their own invitation (the ceiling rule forbids changing your own membership); identity linking has no flow | Owner decision | |
| R15 | The rate limiter and pending-login store are in memory and per process; behind a proxy the limiter sees the proxy address unless configured | Engineering | |
| R16 | The Keycloak image is referenced by tag 26.8.1, not by digest; the CI job that runs it has never run | Engineering | |
| R17 | Performance and capacity are not measured; `app.decide` reads live rows on every call | Phase 7 and later | |

## 6. Recommendation on state

**CONDITIONALLY READY FOR PHASE 7 REVIEW**, as set out with its conditions in `08-final-engineering-report.md`. This replaces the earlier "NOT READY": key-set fetching, SQL-backed ports, the HTTP routes, a real Keycloak run, persisted delegations and denial audit now exist. Items still missing are in the risk register above (R12 and R13 matter most). Not production readiness.
