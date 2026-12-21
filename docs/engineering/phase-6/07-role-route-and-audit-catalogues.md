# Phase 6 Role and Permission Matrix, Route Authorization Matrix and Audit Catalogue

| Field | Value |
|---|---|
| Document ID | P6-D07 (deliverables D10, D14 and D16) |
| Version | 0.1 |
| Status | PROPOSED; independent review pending |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-21 |

Everything below is read from the migrations and handler in the repository. Where something does not exist the row says so.

## 1. Role and permission matrix (D10)

Source of truth: `libs/identity/sql/001_identity_foundation.sql` (seed), `003_step_up_delegation_and_audit_gaps.sql` (step-up flags). The TypeScript copy in `modules/identity-access/domain/permissions.ts` is checked against the SQL by `catalogue-parity.test.ts`. There are no wildcards. Roles are fixed; a tenant cannot define its own.

| Permission | Needs level-2 (MFA) | `tenant_admin` | `membership_manager` | `member` | Delegable to an agent |
|---|---|---|---|---|---|
| `membership.read` | no | yes | yes | yes | yes |
| `membership.invite` | no | yes | yes | no | yes |
| `membership.change_status` | **yes** | yes | yes | no | no |
| `role.assign` | **yes** | yes | yes | no | no |
| `role.revoke` | **yes** | yes | no | no | no |
| `security_event.read` | no | yes | no | no | yes |

Rules the database enforces on top of the table (each has a test; see the traceability matrix, P6-R33 and P6-R35):

- You can only assign a role whose permissions you hold in full, and revoke a role whose permissions you hold in full.
- You can only suspend or revoke a member whose permissions you hold in full (a manager cannot lock out an administrator).
- Nobody assigns a role to themselves, revokes their own role, or changes their own membership.
- A target must be an active member of the same tenant. A revoked role or membership is final.
- Operator access is not a role: it is a time-limited, approved grant (`identity.privileged_grant`) for named permissions in one tenant, held by a person with the `operator` platform role, and it always needs level 2. A grant cannot be used to assign roles or lock out administrators.
- Platform roles (`operator`, `grant_approver`) are separate from tenant roles and are held only by active humans.

## 2. Route authorization matrix (D14)

These are the only HTTP routes in the repository (`modules/identity-access/infrastructure/http-auth.ts`). No business endpoint exists, so no business route can be mapped yet. **When the first one is added, a test must fail if a route has no entry here**; that coverage check does not exist yet.

Every route also: answers with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`; is rate limited per remote address and path (default 30 per minute, then `429`); uses fixed error text; and never returns the cause of a failure.

| Route | Who may call | Authentication | Authorization | CSRF / origin | Effects | Failure answers |
|---|---|---|---|---|---|---|
| `GET /auth/login` | anyone | none | none | none (a GET that only starts a login) | creates a pending login (state, nonce, code verifier kept server-side, 10 minutes, single use, at most 5000), sets cookie `mr_login`, redirects to the provider with PKCE S256 | `503` when the store is full |
| `GET /auth/callback` | the browser that started a login | the provider's signed ID token, verified | the person must be a linked, active principal | the `mr_login` cookie must match a pending login created by this server; state must equal the saved state | consumes the pending login; creates a session; sets cookie `mr_session` (HttpOnly, Secure, SameSite=Strict, path `/auth`); redirects to a **fixed** configured address | `401 sign-in failed` for every cause |
| `POST /auth/refresh` | the holder of a session cookie | the current refresh token | none beyond the session | `Origin` must equal the allowed origin exactly; JSON content type; body at most 2 KB | rotates the refresh token; a replayed old token ends the whole session | `401 session ended` and the cookie is cleared |
| `POST /auth/logout` | anyone with the origin | the current refresh token ends the session | none | same as above | ends the session if the token is current; always clears the cookie | `204` either way |
| `POST /auth/tenant` | a signed-in person | a live session (current refresh token, within idle and absolute limits, principal active) | an active membership in an active tenant, decided by `selectTenant` | same as `refresh`; `tenantId` must be a lowercase UUID | mints a tenant token (at most 60 seconds) carrying the principal and the session's assurance (`mfa` only for a level-2 session) | `401 session ended`; `403 tenant not available` for every refusal; `400` for a malformed request |

Known limits:

- `POST /auth/tenant` depends on `tenantState` and `membershipStatus` ports that **have no database implementation**; today only fakes provide them (risk R12).
- The rate limiter keys on the socket address; behind a proxy that is the proxy unless the deployment is configured to pass the real address.
- No test drives a real browser, a TLS-terminating proxy or load.

## 3. Audit catalogue (D16)

### 3.1 Recorded: `app.security_event` (tenant-owned, append-only even for a superuser)

Written by the recorder `identity_audit.record`, which can be called only from a trigger, in the same transaction as the change: if the event cannot be written, the change does not happen. Readable only through a token holding `security_event.read`, and only for the caller's tenant.

| `event_type` | When | Actor | Subject | Detail | Extra |
|---|---|---|---|---|---|
| `membership.invited` | a membership is created | the signed-in principal | the new membership | the starting status | `on_behalf_of` when an agent acted |
| `membership.status_changed` | a membership status changes | the principal | the membership | `old>new` | `on_behalf_of` |
| `role.assigned` | a role is assigned | the principal | the membership | the role | `on_behalf_of` |
| `role.revoked` | a role assignment is revoked | the principal | the membership | the role | `on_behalf_of` |
| `delegation.created` | a delegation is created | the initiator | the agent's membership | the permissions | none |
| `delegation.revoked` | a delegation is revoked | the revoker | the agent's membership | the permissions | none |
| `access.denied` | the **application** calls `recordDenial` after a refusal | the principal | none | `permission:outcome` (`DENY`, `INVALID_PRINCIPAL` or `REQUIRE_STEP_UP`) | at most one per person, permission and outcome per minute |

Each row carries the tenant, a monotonic id and the time (`occurred_at`). Evidence: "each successful membership or role change records one event...", "events are append-only even for a superuser", "if the event cannot be written the action does not happen", the delegation and denial tests.

### 3.2 Recorded: `identity.admin_change` (global, append-only)

Every insert or update of a membership, role assignment or delegation made by anything other than the runtime role (the owner role, a superuser, a repair). Columns: time, database user, session user, table, operation, tenant, row id, a short detail. It names a **database user, not a person**.

### 3.3 State kept as columns, not events

| Table | What it keeps |
|---|---|
| `identity.session` | issue, last-seen, expiry, revocation time, assurance; used refresh digests |
| `identity.privileged_grant` | requester, approver, start, expiry, revocation, review-due and reviewed times (stamped by the database) |
| `identity.platform_role` | granted and revoked times |

### 3.4 Not recorded anywhere (MISSING, risk R13)

- successful and failed sign-ins, with a reason code;
- session creation, refresh, logout and **replay detection** as events (the session is revoked but nothing is emitted);
- the privileged-grant lifecycle as security events (request, approval, use, revocation, expiry, review);
- notification of a break-glass grant to a second person;
- denials that the application never reports.

Do not describe the platform as fully audited until these exist.

### 3.5 What an event must never contain

Refresh tokens, tenant tokens, client secrets, passwords, one-time codes, ID tokens, provider error text that could carry a token, and email addresses or names (identity is a subject id). The tests assert that failure reasons contain no key material; there is no automated scan of event text.
