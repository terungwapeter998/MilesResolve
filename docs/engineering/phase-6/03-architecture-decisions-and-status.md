# Phase 6 Architecture Decisions, Module Map, Risks and Status

| Field | Value |
|---|---|
| Document ID | P6-D03 (covers D05, D06, D07, D10, D11, D13, D21, D22 in part) |
| Version | 0.1 |
| Status | PROPOSED |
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
| Denied attempts recorded | **MISSING** (rolled-back statement cannot keep its audit row; needs an autonomous write path; HAZARD case documents it) | |
| Delegation for agents: subset of initiator at creation, rechecked at use, expiry, revocation, tenant-bound | IMPLEMENTED as pure logic; **not persisted, no caller** | `delegation.test.ts` |
| Privileged grants: reason, single tenant, no wildcard, different approver, capped window, break-glass with review owed | IMPLEMENTED as logic (`privileged.test.ts`) and **persisted and enforced** in `identity.privileged_grant`; `app.decide` honours an active grant; approval and revocation are stamped by the database and final; a grant cannot be used to assign roles or lock out administrators; the operator's own id is the recorded actor. **No platform role catalogue (who may approve is not enforced beyond approver differs from requester); no token-issuance path for operators** | migration 002; `run_identity_tests.py` |
| Sign-in decision from a provider-verified assertion: fresh, linked, active only; never creates or links a principal; one public refusal message | IMPLEMENTED as pure logic behind a port; **no provider adapter exists, so nothing yet verifies a real credential** | `sign-in.test.ts` |
| Session rules: idle and absolute expiry, hashed refresh token, rotation, replay revokes the session | IMPLEMENTED as logic (`session.test.ts`), **persisted** in `identity.session` with atomic rotation in `identity.refresh_session`, and **called from TypeScript over a real `pg` connection as the identity role** (sign-in, refresh, logout; eight concurrent refreshes give exactly one success; disabling a principal ends its sessions at once). **No cookie or transport, no device listing, no administrative or credential-change revocation of all sessions** | migration 002; `run_identity_tests.py` |
| Tenant selection: token minted only for an active membership in an active tenant; uniform refusal; fails closed | IMPLEMENTED against ports; **not wired to the database or a signing-key store** | `tenant-selection.test.ts` |
| OIDC provider adapter: strict ID-token verification, PKCE login start and callback, signing-key fetch and cache, session open and refresh over ports | IMPLEMENTED and **exercised against a real Keycloak 26.8.1** (development mode, local Docker): 24 checks, 0 failed, including lockout, PKCE, exact redirect, nonce, code reuse and multi-factor levels. **HTTP routes, cookies and CSRF not written; production-mode Keycloak, key rotation and HTTPS untested** | `oidc-*.test.ts`, `jwks.test.ts`, `sign-in-service.test.ts`, `tools/identity/keycloak/e2e.mjs`, doc 04 |
| Passwords, MFA enrolment and recovery | **Delegated to Keycloak** by decision; platform holds no credentials. Keycloak settings listed in doc 04 are unverified | |
| Cookies, CSRF, rate limiting, logout, SAML, identity-linking and invitation flows | **NOT STARTED** (no endpoint exists to protect) | |
| Service identities and credentials, webhook signatures | **NOT STARTED** | |
| Invitation acceptance flow, permission cache | **NOT STARTED** (no cache exists; decisions read live rows) | |
| API authorization matrix | **NOT APPLICABLE YET**: no endpoint exists (I-F01). A coverage check must be added with the first route | |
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

All other threats in brief section 18 (credential, session, MFA, token theft, replay, OAuth, impersonation, enumeration, DoS) have **no control yet** because the capability does not exist.

## 5. Residual risks

| ID | Risk | Owner | Note |
|---|---|---|---|
| R1 | Keycloak is verified only in development mode on loopback; HTTPS, production hardening, key rotation, password policy, email verification and admin exposure are unverified (doc 04 section 3). Keycloak does not emit `amr` by default; multi-factor depends on the levelled flow and on a platform policy for when to request level 2, which is not yet wired | Owner (operates Keycloak) | |
| R11 | Self-hosted identity provider: an outage blocks new sign-ins, and its patching, backup and key rotation are the owner's | Owner | accepted with the decision |
| R2 | Denied attempts are not audited | Phase 6 follow-up | needs autonomous write path |
| R3 | The first tenant administrator is created by the owner role, unaudited | Phase 6 follow-up | |
| R4 | Suites have only run on Windows with PostgreSQL 16.6; never on GitHub or Linux; `main` unprotected | Owner | Gate 18 |
| R5 | `REPEATABLE READ` and real PgBouncer behaviour untested | Phase 6 follow-up | |
| R6 | Delegations are logic without storage; privileged grants are stored but nothing outside the tests calls them (sessions are now called from TypeScript); they enforce nothing until persisted and called | Phase 6 follow-up | |
| R7 | No independent review of any Phase 6 work | Owner | the automated review found one real defect, now fixed |
| R9 | An operator with a grant can use `app.decide`-gated identity actions, but business data (Phase 7) has no decision gate yet; a tenant token alone still reads tenant rows under row security. `selectTenant` refuses non-members, so no operator token path exists until one is designed | Phase 7 | |
| R10 | `identity.refresh_session` compares hashes with ordinary equality | Engineering | digests of 256-bit random values |
| R8 | The migration was edited in place after commit because it has never been deployed; once any environment applies it, changes must be new migrations | Engineering | |

## 6. Recommendation on state

**NOT READY** for a Phase 7 review as a complete Phase 6: key-set fetching, SQL-backed ports and HTTP routes, a real Keycloak run, service identity, persisted delegations and denied-attempt audit are absent. The provider-neutral foundation above is ready for independent review.
