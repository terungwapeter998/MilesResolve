# Phase 6 Final Engineering Report

| Field | Value |
|---|---|
| Document ID | P6-D08 (deliverable D23) |
| Version | 0.1 |
| Status | SUBMITTED FOR REVIEW; not approved |
| Approval status | Not approved; no independent review has taken place |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Branch | `phase-6-identity-foundation` (local; never pushed) |
| Created | 2026-12-21 |

This report describes what exists in the repository and what was run, and nothing else. A passing phase is not production readiness, and this report does not claim it.

---

## A. Executive engineering summary

**Intended:** an identity, authentication, authorization, access-control and privileged-operations foundation for the multi-tenant modular monolith, without weakening Phase 5 tenant isolation, with fail-closed behavior, an established identity provider instead of home-made authentication, and evidence for every claim.

**Achieved:**

- **A principal model** (`identity.principal`, `external_identity`) with immutable ids, humans and services, and links by provider subject, never by email.
- **Authorization decided in the database** (`app.decide`) from a signed tenant token, with explicit roles and permissions, membership separate from role, ceilings and no-self rules on every change, step-up for sensitive actions, and immediate effect of revocation.
- **Privileged access** as approved, time-limited, single-tenant grants for designated operators, plus capped break-glass with a review owed.
- **Persisted agent delegations** that can only narrow what their initiator holds right now.
- **Audit** that is append-only, written in the same transaction as the change, plus a log of changes made outside the application role.
- **Authentication through self-hosted Keycloak** (ADR-010, your decision of 2026-12-21): strict ID-token verification, PKCE login, signing-key fetch and rotation, hashed rotating sessions with replay detection, and an HTTP layer on `node:http` with no new web dependency. The only dependency added is `pg` (approved).
- **Verification** against a real PostgreSQL 16.6 (four database suites) and a real Keycloak 26.8.1 in Docker (development mode over HTTP and production mode over HTTPS).

**Not achieved:** a way for a signed-in person to actually reach tenant data (the tenant-selection lookup has no database implementation), service credentials, audit of sign-ins, any business-data decision gate (Phase 7), any run on GitHub or Linux, and any independent review. See sections O to Q.

## B. Repository forensic findings

Full report: `01-identity-forensic-report.md` (starting commit `9f2397d`). Phase 5 dependency verification: `02-phase-5-dependency-verification.md`.

- **There was no authentication, session, credential, role, permission or authorization code** (I-F01, MISSING). ADR-010 was open (I-F02). The tenant token carried no principal (I-F04), nothing minted it from a verified person (I-F05), and any holder of a tenant token could create and change memberships (I-F03).
- Phase 5's database foundation was sufficient and was not weakened. It had never run on GitHub or Linux (I-F12), and `main` is still unprotected.
- `.npmrc` sets `ignore-scripts=true` (I-F11) and TypeScript is the only approved language (I-F13).

## C. Architectural decisions

| ADR | Decision | Where |
|---|---|---|
| ADR-P6-01 | Modular monolith; one module `modules/identity-access` for BC-02; business-action authorization stays in BC-09 | doc 03 |
| ADR-P6-02 | Retain TypeScript and PostgreSQL; use `node:crypto`; add nothing except the approved `pg` | doc 03, doc 04 section 6 |
| ADR-P6-03 | RBAC enforced in the database; fixed conditions in code | doc 03 |
| ADR-P6-04 | The principal (and the level-2 claim) travel in the signed tenant token | doc 03; `libs/tenant-context/src/token.ts` |
| ADR-010 | Self-hosted Keycloak with OpenID Connect (authorization code, PKCE S256, confidential client); SAML later inside Keycloak | `docs/phase-0/05-decisions.md`; doc 04 |

All are decided by you or proposed by me and **unreviewed by anyone else**.

## D. Modular-monolith structure

| Path | Role |
|---|---|
| `modules/identity-access/api` | the only importable surface (rule FF-01) |
| `.../domain` | pure logic: permissions, evaluator, delegation, privileged grants, sign-in decision, session rules; no I/O imports |
| `.../application` | use cases over ports: tenant selection, ID-token verification, login flow, key source, sign-in service |
| `.../infrastructure` | `pg` ports and pool, the HTTP handler, rate limiter and pending-login store |
| `libs/identity/sql` | migrations 001 to 003 |
| `libs/tenant-context` | Phase 5 token and `withTenant`; gained an optional `sub` and `mfa` claim |

Registered in `architecture/module-map.json`. The architecture checker reports one module, no violations, and its 15 tests pass. Data ownership: only the identity migrations touch `identity.*`, role assignments, delegations and security events; the runtime role has column-level grants only.

## E. Programming language and technology decisions

- **Retained:** TypeScript on Node 24, PostgreSQL 16, `node:crypto`, Python for tooling.
- **Introduced:** `pg` 8.23.1 and `@types/pg` 8.23.1 (exact versions, MIT, about three months old, 14 packages, none with an install script, `npm audit` clean at install). Keycloak 26.8.1 as a deployed service.
- **Rejected:** a hosted provider (residency unknown and a per-user cost), building credentials ourselves (forbidden by the repository rule), a JWT library (`node:crypto` is enough and avoids a dependency), and a web framework (`node:http` is enough for five routes).
- **Deferred:** SAML, WebAuthn passkeys beyond what Keycloak offers, a shared store for rate limits.

## F. Identity and authentication

**Implemented and tested:** principals and links (P6-R01 to R05); provider-neutral sign-in decision (R11); ID-token verification (R12); login flow with PKCE (R13); key source with rotation (R14); sessions (R15); logout (R16); HTTP layer (R17); level-2 recognition (R18).

**Verified against a real Keycloak 26.8.1:** 40 checks over HTTP and 42 over HTTPS, 0 failed, covering discovery, S256, key set, password login, token verification, code reuse, nonce, state, wrong client secret, PKCE required, exact redirect, implicit and direct grants off, `client_credentials` refused, no registration, lockout with a control, level-2 login with a control and an enrolment redirect, password policy, unverified email, disabled user, admin API refusing anonymous callers, and real key rotation.

**Not verified:** a browser session, a reverse proxy, a real certificate chain, SMTP delivery, admin console exposure, admin MFA, backup and restore of Keycloak.

**Finding worth knowing:** Keycloak emits no `amr` claim by default and reports `acr="1"` even after a one-time code. Multi-factor is therefore expressed as a level: a levelled browser flow, `acr_values=2` on the login, and `mfaAcrValues: ["2"]` in the verifier. Without that configuration the platform would never see a second factor.

## G. Authorization

- **One decision, in the database:** `app.decide(permission)` answers `ALLOW`, `DENY`, `INVALID_PRINCIPAL`, `POLICY_UNAVAILABLE` or `REQUIRE_STEP_UP`. Any error or unknown answer is mapped to `POLICY_UNAVAILABLE` by `decideInDatabase`, never to allow.
- **Order:** role permission, then privileged grant, then delegation. Sensitive permissions need a level-2 token in the role and grant paths and are never delegable.
- **Enforcement points:** triggers on `app.membership`, `app.role_assignment` and `app.delegation` call the decision and the ceiling rules; the audit triggers write the event.
- **Catalogue:** `01-` to `07-` docs; role matrix in doc 07 section 1. No wildcards.
- **Not done:** a decision gate on business data (Phase 7), and a coverage check that every future route is in the route matrix.

## H. Tenant integration

- The identity tables follow the Phase 5 rules: forced row security, tenant predicate, composite keys where tenant-owned, the allow-listed definer functions only.
- A principal's authority in one tenant gives nothing in another; a suspended tenant stops every decision (tests in the identity suite).
- The Phase 5 suites are unchanged and pass: 47, 38 and 51 cases, 0 failed.
- **Gap:** `selectTenant` needs the tenant state and the person's membership, and membership rows cannot be read without a tenant token. The database implementation of those two lookups is **not built**; it needs a narrow definer function or role, which touches Phase 5 and is your decision (R12).
- **Hazard:** at `REPEATABLE READ` a revoked role keeps working until the transaction ends. Runtime code must stay at `READ COMMITTED`.

## I. Privileged access

- **Operator grants:** request, approval by a different person holding `grant_approver`, at most 8 hours, one tenant, explicit permissions, a real reason; revocation and expiry stop access on the next statement; the operator needs the `operator` platform role and a level-2 session.
- **Break-glass:** at most one hour, no approver, a review always owed. **The review is recorded but not enforced or announced** (R13).
- **A grant cannot** assign roles or lock out administrators; what an operator does is recorded under the operator's own id.
- **Missing:** support access and any route that gives an operator a tenant token (R9). Today operator access exists only at the database.

## J. Machine and AI identity

- Service principals exist. A delegation lets an agent act inside what its initiator holds now: narrow-only, at most one hour, one tenant, revocable, never for sensitive permissions, no onward delegation, and it ends when the initiator loses the permission, is suspended or is disabled. The event names the agent and who it acted for.
- **No AI component exists in the repository.** "AI cannot authorize" is true by construction (the decision reads only database rows and the signed token), not by a test against an agent.
- **Missing:** service credentials, rotation and webhook signatures (P6-R06).

## K. Security findings

| # | Finding | How found | Result |
|---|---|---|---|
| 1 | A membership manager could suspend or revoke a tenant administrator | automated security review of the first commit | fixed (ceiling rule), tested |
| 2 | Role revocation had no ceiling (not exploitable with today's roles, because only the administrator can revoke) | automated security review of migration 003 | fixed in migration 003, tested |
| 3 | An operator with no membership could not see their own principal row, so their grants were silently ignored | a failing test | fixed (`self_visible` policy), tested |
| 4 | Keycloak emits no `amr`; multi-factor would never be detected | the real-server run | fixed by the levelled flow and configuration |
| 5 | The secret scanner flagged a fake token in a test | the scanner | fixed in the test; the scanner was not loosened |
| 6 | An invitee cannot accept their own invitation (the ceiling rule forbids changing your own membership) | analysis | **open**, a design decision (R14) |
| 7 | Review comments on migration 003 about an `AND true OR` condition and about approver equals requester | automated review | **not defects**: the first was my own deliberate mutation test, since reverted; the second is already enforced by a check constraint in migration 002 |

I broke controls on purpose to prove the tests catch them: removing the approver check, the grant expiry, refresh validation, signature, nonce and algorithm checks, logout, replay handling, step-up, the delegation recheck, and the HTTP origin check, login-cookie binding and cookie clearing. Each was caught and the file restored.

**No human has reviewed any of this.** The automated reviewer found two real defects, which shows review finds things; it is not a substitute.

## L. Database and migration changes

| Migration | Contents |
|---|---|
| `libs/tenant-context/sql/001`, `002` | Phase 5 (unchanged) |
| `libs/identity/sql/001_identity_foundation.sql` | principals, external identities, permissions, roles, role assignments, security events, `app.decide`, authorization and audit triggers, the recorder |
| `.../002_sessions_and_privileged_grants.sql` | sessions with atomic rotation, privileged grants, a self-visibility policy |
| `.../003_step_up_delegation_and_audit_gaps.sql` | step-up and the `mfa` claim, platform roles, delegations, denial audit, out-of-band change log, revoke ceiling |

**Integrity checks:** the catalogue cases (row security enabled and forced with a policy on every tenant table, composite keys, the allow-listed definer functions, no privileged login role, least-privilege grants); the migration linter reports 0 violations.

**Caveat (R8):** migrations 001 to 003 were edited in place after being committed because they have never been deployed. Once any environment applies them, changes must be new migrations. No data migration or backfill was needed; nothing was deployed.

## M. Test evidence

Run on one Windows machine, 2026-12-21; PostgreSQL 16.6; Node 24.19.0; Keycloak 26.8.1 in Docker.

| Command | Result |
|---|---|
| `npm run verify` | typecheck clean; 133 unit tests pass; 15 architecture tests pass; module graph: 1 module, 0 violations |
| `python security/tests/rls/run_identity_tests.py` | 88 cases (86 tests, 2 hazards), 0 failed; includes the TypeScript session and session-reader checks over a real `pg` connection as `mr_identity` |
| `python security/tests/rls/run_rls_tests.py` | 47 cases (34 tests, 13 hazards), 0 failed |
| `python security/tests/rls/run_signed_context_tests.py` | 38 cases (36 tests, 2 hazards), 0 failed |
| `python security/tests/rls/run_tenant_registry_tests.py` | 51 cases, 0 failed |
| `node tools/identity/keycloak/e2e.mjs` | 40 checks, 0 failed |
| `node tools/identity/keycloak/e2e.mjs --tls` | 42 checks, 0 failed |
| `python tools/migrations/check_migrations.py` | 0 violations |
| `python tools/ci/check_workflows.py` | 0 violations |
| `python security/tools/scan_secrets.py --worktree` | 0 findings in 281 files |

Hazards are documented behaviors, not failures: denied attempts cannot record themselves (hence the caller-driven `recordDenial`), and `REPEATABLE READ` staleness.

**Limitations:** nothing has run on GitHub or Linux; no browser, reverse proxy, load or failover test; a real Keycloak outage was not staged; the HTTP layer was tested with a loopback server and fakes; the Keycloak image is referenced by tag, not digest; no fuzzing or external penetration test.

## N. Performance and resilience

- **Performance: NOT MEASURED.** No benchmark, latency or capacity test was run. No claim is made, including for the per-statement cost of `app.decide`, which reads live rows each time and will add up on busy paths.
- **Resilience, tested:** an unreachable database refuses sign-in and refresh; any decision error is not an allow; a failing port in tenant selection refuses; a failing dependency in the HTTP layer answers a fixed error with no detail; the key source fails closed when stale too long; the stores and limiter are bounded.
- **Resilience, not tested:** a real Keycloak outage, database failover, connection-pool exhaustion, clock skew between machines, restarts (the in-memory limiter and pending logins reset).

## O. Outstanding work

| Item | Status | Why |
|---|---|---|
| Database lookup of tenant state and membership for tenant selection | BLOCKED on your decision | touches Phase 5; needs a narrow definer function or role (R12) |
| Invitation acceptance and identity-linking flows | BLOCKED on your decision | how a person proves they were invited (R14) |
| Service credentials, rotation, webhook signatures | MISSING | not started |
| Audit of sign-in, refresh, logout, replay, grant lifecycle; break-glass notification | MISSING | R13 |
| Sending a refused user back to log in at level 2 | MISSING | the database refuses and `loginAcr` exists, but nothing connects them |
| Operator and support routes | MISSING | R9 |
| Business-data decision gate | DEFERRED to Phase 7 | |
| Application callers of `recordDenial` and of the grant and delegation tables | MISSING | the database enforces them; nothing calls them yet |
| A check that every route has a row in the route matrix | MISSING | add with the first business route |
| Keycloak: backup and restore, SMTP, admin exposure and MFA, digest pinning | NOT TESTED / PROPOSED | R1, R11 |
| Back-channel logout, SAML, passkeys | DEFERRED | |
| Shared rate-limit and pending-login store for several instances | DEFERRED | R15 |
| Performance measurement | NOT TESTED | |
| Run on GitHub and Linux; protect `main`; independent review | BLOCKED on you | R4, R7 |

## P. Exit-gate assessment

| Gate | Result | Basis |
|---|---|---|
| 1 Repository truth | **PASS** | doc 01 and 02, with file and symbol references |
| 2 Phase 5 integration | **CONDITIONAL** | isolation not weakened and Phase 5 suites pass; the tenant-selection lookup is not built (R12) and the `REPEATABLE READ` hazard stands |
| 3 Modular-monolith architecture | **PASS** | one registered module, boundary rules enforced by tests; only one module exists to bound |
| 4 Technology decisions | **PASS** | ADR-P6-02, ADR-010, the `pg` record; reviewed by no one else |
| 5 Identity authority | **CONDITIONAL** | human and service principals are stable and tested; service credentials missing |
| 6 Authentication | **CONDITIONAL** | verified against a real Keycloak over HTTP and HTTPS, within the approved scope; not exercised in a browser or deployment; account recovery, MFA enrolment, SMTP and invitation are not verified |
| 7 Authorization | **CONDITIONAL** | deterministic and fail-closed in the database, with step-up and ceilings; no business data to protect yet and no route-coverage check |
| 8 Tenant access | **CONDITIONAL** | cross-tenant denial tested adversarially in four database suites; never run on Linux or GitHub; no operator token path |
| 9 Privileged access | **CONDITIONAL** | grants, platform roles, break-glass and step-up enforced at the database; no operator route, no support access, review not enforced |
| 10 AI security | **CONDITIONAL** | delegation limits tested at the database; no agent runtime or service credential exists, so nothing was tested against an agent |
| 11 Database integrity | **PASS** | constraints, ownership, least-privilege grants and the definer allow-list tested (PostgreSQL 16.6, Windows) |
| 12 Audit evidence | **CONDITIONAL** | membership, role and delegation events are append-only and atomic; sign-in and grant lifecycle are not recorded; denial recording depends on a caller that does not exist yet |
| 13 Adversarial verification | **CONDITIONAL** | forgery, replay, races, step-up downgrade and mutation checks done; no external penetration test, fuzzing or independent reviewer |
| 14 Reliability | **CONDITIONAL** | fail-closed paths tested with fakes and an unreachable database; no staged outage, no performance or capacity data |
| 15 Documentation | **CONDITIONAL** | documents 01 to 08 describe the implementation and mark design apart from code; no one else has checked them against it |
| 16 Residual risk | **PASS** | register in doc 03 section 5, classified with owners; its completeness depends on review |
| 17 Owner approval | **NOT TESTED** | this report is the submission |

17 gates: 5 PASS, 11 CONDITIONAL, 0 FAIL, 1 NOT TESTED. (Counted from the table above.)

## Q. Final recommendation

**CONDITIONALLY READY FOR PHASE 7 REVIEW.**

Reasons: the identity, membership, role, privilege, delegation, session and audit foundation Phase 7 needs is built and tested at the database, and the authentication path is verified against a real provider. No blocking defect is known. Conditions, in order of how much they matter:

1. **An independent review** of the migrations, the decision function and the HTTP layer, and a run of all suites on Linux in CI.
2. **Your decision on how tenant selection reads tenant state and membership** (R12). Until it is made, nobody can sign in and reach tenant data end to end.
3. **Audit of sign-in, replay and grant lifecycle, and a notification and enforced review for break-glass** (R13) before any operator uses the system.
4. **A design for service credentials** before any agent runs.
5. **A decision gate on business data in Phase 7** (R9) before a real customer's data is stored.

This is my assessment, not an approval; you decide. Readiness for Phase 7 review is **not** production readiness: no deployment, penetration test, performance test, backup restore or operational rehearsal exists.
