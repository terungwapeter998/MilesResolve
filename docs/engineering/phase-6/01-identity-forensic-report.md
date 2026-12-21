# Identity and Access Forensic Report

| Field | Value |
|---|---|
| Document ID | P6-D01 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Classes: VERIFIED, OBSERVED, INFERRED, PROPOSED, MISSING, DEFECTIVE, DEFERRED, UNKNOWN. Stage 1 was read-only; only this directory was written.

## 1. Baseline

| Item | Value | Source |
|---|---|---|
| Repository | `terungwapeter998/milesresolve`, public | `git remote -v` |
| Starting commit | `9f2397df6aaccbc39ee5e35d890b8e3330de3f58` on `phase-5-tenant-foundation` (pushed) | `git rev-parse HEAD` |
| Working tree | Clean | `git status -s` |
| Work branch | `phase-6-identity-foundation`, created from the starting commit | `git checkout -b` |
| Remote branches | `main` (`c06824c`), `phase-4-first-increment`, `phase-5-tenant-foundation` | `git ls-remote --heads` |
| GitHub, public API, 22:52 UTC | No pull requests; 1 Actions run in total (the old workflow on `main`, success); `main` `protected: false` | REST API |
| Access limits | `gh` not signed in; GitHub settings unreadable; no identity provider, no staging or production environment; no real personal data (SR-06) | `gh auth status` |

Commands: `git rev-parse`, `git status`, `git ls-remote`, `git ls-files`, `grep` over tracked non-document files and over `docs/`, `node -e` checks of `node:crypto`, `curl` to the public GitHub API. No test suites were re-run for this report; Phase 5 results are cited with their times in doc 02.

## 2. What exists

**There is no authentication, session, credential, token-issuance, role, permission, authorization or privileged-access code.** A search of every tracked non-document file for password, argon, bcrypt, oauth, oidc, saml, session, login, principal, permission, role, jwt, passkey, webauthn and totp matched only incidental words in the isolation tests, the migration linter and the Phase 5 SQL. There is no application entry point, route, controller, middleware, guard or API (`git ls-files` shows none). The only dependencies are `typescript` and `@types/node`. Identity-adjacent objects that **do** exist: the tenant-context token library (`libs/tenant-context/src`), `app_verify.verify_active_tenant`, the tenant registry and lifecycle (`platform.*`), the minimal `app.membership` table, database roles `mr_app`, `mr_dispatcher`, `mr_platform`, `mr_verifier`, `mr_owner`, and signing-key storage `app_private.tenant_keys`. None of these authenticates a person or workload.

## 3. Findings

| ID | Evidence | Finding | Class |
|---|---|---|---|
| I-F01 | search above | No identity, authentication, session or authorization implementation exists. Every Phase 6 capability is new; none of it can be assessed for defects | MISSING |
| I-F02 | `docs/phase-0/05-decisions.md:146` | ADR-010 (identity provider) is OPEN; constraint "No hand-built authentication"; consequence "Phase 6 waits on it". The authentication mechanism cannot be chosen from repository evidence | UNKNOWN (owner decision) |
| I-F03 | `002_tenant_registry.sql`, `app.membership` | `principal_id` is an opaque UUID with no principal table. Any code holding a valid tenant token can insert memberships (status `invited`) and move their status: authorization of membership changes is absent (accepted risk recorded in Phase 5 IMP5-05) | MISSING |
| I-F04 | `libs/tenant-context/src/token.ts` | The signed token carries `tid, kid, iat, exp, jti, aud`: no principal, membership or role. The database cannot attribute an action to a person or workload (Phase 5 T-F03) | MISSING |
| I-F05 | repository | Nothing mints a tenant token from a verified principal and an active membership. `mintTenantToken` has no caller (Phase 5 T-F04) | MISSING |
| I-F06 | `docs/phase-2/09-bounded-contexts.md` BC-02, BC-09; ADR-023 | Approved boundary: BC-02 owns users, service identities, roles, permissions and access grants and **excludes action authorization**; BC-09 owns policies, decisions, approvals and authorized actions. The Phase 6 brief's "Authorization" module must be the BC-02 **access** decision, not business-action authorization (doc 05) | OBSERVED (approved) |
| I-F07 | `docs/phase-0/programs/program-2.md` | Program II assigns the append-only audit primitive to Phase 7 (WP7.3); the Phase 6 brief assigns security audit events to Phase 6. An interim identity event record is needed that Phase 7 can absorb | OBSERVED (conflict) |
| I-F08 | `docs/phase-2/09-bounded-contexts.md` BC-02 | "Membership binds a user to one tenant per session"; revocation "checked on consequential paths"; events `access.granted`, `access.revoked`; consumes `tenant.state_changed` | OBSERVED (approved) |
| I-F09 | `docs/security/phase-3/19..22` | Phase 3 identity, authorization, operator-access and workload-identity requirements exist and are provider-neutral, but are all PROPOSED and unreviewed (Gate 18 open). They are design input, not approved requirements | OBSERVED |
| I-F10 | `node -e` (Node 24.19.0) | `node:crypto` provides `argon2`, `argon2Sync`, `scrypt`, `timingSafeEqual`, `createHmac`, `sign`, `verify` and `hkdf`. `argon2Sync('argon2id', …)` ran with memory 19456, passes 2, parallelism 1 and returned a 32-byte tag; a 4-byte nonce was refused (`ERR_OUT_OF_RANGE`). No dependency and no install script is needed for Argon2id | VERIFIED (availability only; no benchmark) |
| I-F11 | `.npmrc` | `ignore-scripts=true`: any library that needs an install-time build step (native addons) conflicts with the approved policy and needs an ADR | OBSERVED |
| I-F12 | Phase 5 doc 44 | Phase 5 code has never run on GitHub or Linux; the signed-context and registry suites rely on `pgcrypto` and PostgreSQL 16 on the runner (E-F18) | OBSERVED (carried) |
| I-F13 | `phase-2/17-adrs.md` | ADR-002 (core language) was proposed in Phase 2 and approved by the owner on 2026-12-20 (Phase 3 doc 46 D-7); TypeScript is the only approved implementation language | OBSERVED |
| I-F14 | repository | No machine or service identity exists beyond database roles; no API keys, no webhook secrets, no AI agent identity (Phase 5 sections 14 to 17 are design-only) | MISSING |

## 4. Execution traces required by the brief (section 5.6)

Registration, authentication, session creation, tenant selection, protected API access, resource authorization, denial, token refresh, logout, credential recovery, privileged access, user-initiated background work and service authentication: **none of these workflows exists**, so none can be traced. This is stated, not worked around: there is no entry point to trace from.

## 5. Stop-condition check (brief section 27)

Condition 15 applies to one path only: the authentication mechanism (sign-in, credentials, sessions) cannot be established from evidence because ADR-010 is open. That path is isolated and routed to an owner decision (doc 04). No other condition is triggered: tenant identity is authoritative at the database boundary (Phase 5), nothing bypasses isolation, no unreviewed library, secret or migration is involved. Provider-neutral work (principal and external-identity model, membership, roles and permissions, access decision, grants, audit, module boundaries) is independent of the provider and may proceed once approved.
