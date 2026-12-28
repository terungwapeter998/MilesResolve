# Phase 6 Operational Runbooks

| Field | Value |
|---|---|
| Document ID | P6-D05 (deliverable D20) |
| Version | 0.1 |
| Status | PROPOSED; independent review pending (Gate 18 of the program, Gate 17 of the Phase 6 brief) |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-21 |

## How to read this document

Each runbook says **who** may do it, **what it does**, the **exact steps**, **how to check it worked**, and its **evidence status**:

- **EXERCISED**: the SQL or code path is covered by an automated test in this repository, run against PostgreSQL 16.6 (Windows) or a real Keycloak 26.8.1 (Docker). The procedure as a whole has not been run by an operator.
- **PROPOSED**: written from the design; no test exercises it. Run it first in a non-production environment.

No runbook here has been rehearsed by a person, and nothing has run on Linux or GitHub. Placeholders are in `<angle brackets>`. Never paste a secret, refresh token, tenant token or client secret into a ticket or chat.

### Database roles used

| Role | Used for | Can read tenant data? |
|---|---|---|
| `mr_identity` | principals, external identities, sessions, privileged grants, platform roles | no |
| `mr_owner` / superuser | break-glass repairs and the first tenant administrator; every such change is written to `identity.admin_change` | yes |
| `mr_verifier` | owns the tenant signing keys | no |
| `mr_app` | the application at run time | only its own tenant, through a signed token |

### Facts the runbooks rely on

- A tenant token lives at most **60 seconds** (`MAX_TTL_SECONDS`). Revoking a session or disabling a person does **not** recall a token already minted; it stops being valid within 60 seconds. Actions that go through the access decision (`app.decide`) stop on the **next statement**, because the decision reads live rows.
- **Ordinary tenant-scoped reads need only a valid tenant token.** Until business data has a decision gate (Phase 7), a stolen token can read tenant rows for up to 60 seconds even after the person is disabled (residual risk R9).
- The platform has **no back-channel logout** from Keycloak. Ending a Keycloak session does not end the platform session. Always revoke platform sessions as well (RB-01).
- Access denials are recorded only when the application calls `recordDenial` (RB-10 explains the limit).

---

## RB-01 Revoke a person's sessions (suspected account or device compromise)

**Who:** two people if possible: the on-call engineer and the person's manager. **Status:** EXERCISED (session revocation, replay revocation, principal disable cascade); the Keycloak step is PROPOSED.

1. Identify the person's principal id. Never use an email address; identity is `identity.external_identity (provider, subject)`.
   ```sql
   -- as mr_identity
   SELECT principal_id FROM identity.external_identity WHERE provider = 'keycloak' AND subject = '<keycloak user id>';
   ```
2. Revoke every live platform session. Revocation is final and the row is kept.
   ```sql
   UPDATE identity.session SET revoked_at = now()
   WHERE principal_id = '<principal id>' AND revoked_at IS NULL
   RETURNING id, assurance, issued_at, last_seen_at;
   ```
3. In Keycloak (admin console or `POST /admin/realms/milesresolve/users/<keycloak user id>/logout`), end that user's Keycloak sessions, and require a password reset if a credential may be known.
4. If the compromise is serious, also run RB-02 (disable), which revokes all sessions again in the same transaction.

**Check:** the same `UPDATE` returns zero rows when repeated. A refresh with the person's old cookie answers `session ended`. Tenant tokens already minted stop working within 60 seconds.
**Limits:** Step 3 depends on Keycloak admin access; if it is down, step 2 alone still ends platform access.

## RB-02 Disable (and later re-enable) a person

**Who:** an administrator with database access to `mr_identity`. **Status:** EXERCISED ("a principal can be disabled and re-enabled and nothing else"; "disabling a principal revokes all its sessions at once"; "disabling ... takes effect on the next statement").

```sql
-- as mr_identity
UPDATE identity.principal SET state = 'disabled' WHERE id = '<principal id>' RETURNING id, state;
```

Effects, all in the database and all tested: every live session is revoked by a trigger; `app.decide` returns `INVALID_PRINCIPAL` for that person on the next statement; a disabled person cannot gain a new external identity; sign-in is refused.

Re-enable only after the cause is closed: `UPDATE identity.principal SET state = 'active' WHERE id = '<principal id>';`. Old sessions stay revoked; the person signs in again.

**Check:** `SELECT state FROM identity.principal WHERE id = '<id>'`; `SELECT count(*) FROM identity.session WHERE principal_id = '<id>' AND revoked_at IS NULL` returns 0.
**Not covered:** removing the person's tenant memberships and roles. Do that per tenant through the application (RB-03) so it is audited.

## RB-03 Suspend a member or revoke a role inside a tenant

**Who:** a tenant administrator, through the application, not by SQL. **Status:** EXERCISED at the database (authorization, ceilings, step-up, audit); no application endpoint exists yet.

The application changes `app.membership.status` or `app.role_assignment.state` inside `withTenant` with a tenant token minted from a **level-2 (MFA) session**. The database enforces:

- the caller must hold `membership.change_status` / `role.revoke`, and these need level 2 (otherwise `step-up required`);
- nobody changes their own membership or role;
- nobody changes a member or role that carries a permission they lack (ceiling);
- each change writes a `security_event` in the same transaction; if the event cannot be written the change does not happen.

**If the application is unavailable** and a repair is urgent, an owner-role change is possible but is recorded in `identity.admin_change` with the database user. Record the reason in the incident ticket; a database user name is not a person, so also note who ran it.

## RB-04 Give someone operator access, and take it away

Operator access is never permanent and never self-approved. **Who:** a requester with the `operator` platform role; a different person with the `grant_approver` role approves. **Status:** EXERCISED ("an operator gets nothing from a request..."; "nobody approves their own request..."; "only active humans hold platform roles..."; "revoking the operator role stops an already approved grant on the next statement").

1. **Give the platform role** (rare, owner decision; both are separate roles):
   ```sql
   -- as mr_identity
   INSERT INTO identity.platform_role (principal_id, role) VALUES ('<principal id>', 'operator');       -- or 'grant_approver'
   ```
   Only an active human can hold a platform role. Rows are never deleted.
2. **Request** (the requester, or an administrator on their behalf):
   ```sql
   INSERT INTO identity.privileged_grant (kind, requester, tenant_id, permissions, reason)
   VALUES ('standard', '<operator principal>', '<tenant id>', ARRAY['membership.read'], '<reason, at least 20 characters>')
   RETURNING id;
   ```
   One tenant, explicit permissions (no wildcards, at most six), a real reason.
3. **Approve** (a different person who holds `grant_approver`; the window is at most 8 hours):
   ```sql
   UPDATE identity.privileged_grant SET approver = '<approver principal>', expires_at = now() + interval '4 hours'
   WHERE id = '<grant id>' AND approver IS NULL RETURNING id, starts_at, expires_at;
   ```
   The database stamps `starts_at`; approval is final and cannot be edited.
4. **Use:** the operator signs in with an **MFA session**. Using a grant always needs level 2 (`REQUIRE_STEP_UP` otherwise). Nothing in the application mints an operator tenant token yet (risk R9), so today this path is exercised only at the database.
5. **End early:** `UPDATE identity.privileged_grant SET revoked_at = now() WHERE id = '<grant id>';` Revocation is final and stops the grant on the next statement. A grant also stops by itself at `expires_at`.
6. **Remove the platform role:** `UPDATE identity.platform_role SET revoked_at = now() WHERE principal_id = '<id>' AND role = 'operator' AND revoked_at IS NULL;` Any approved grant of that person stops on the next statement.

**What a grant cannot do:** assign roles, change memberships, or lock out administrators; an action by an operator is recorded under the operator's own principal id.

## RB-05 Break-glass (emergency access)

**Who:** an operator, one tenant, at most **one hour**, no approver, **a review is always owed**. **Status:** EXERCISED ("break-glass is active at once, capped at one hour, always owes a review, and has no approver").

1. Request:
   ```sql
   INSERT INTO identity.privileged_grant (kind, requester, tenant_id, permissions, reason, expires_at)
   VALUES ('break_glass', '<operator principal>', '<tenant id>', ARRAY['<one needed permission>'], '<incident id and why, at least 20 characters>',
           now() + interval '30 minutes') RETURNING id;
   ```
   The operator must hold the `operator` platform role and sign in at level 2.
2. Tell a second person immediately (the platform does not notify anyone yet; this is a gap, R13).
3. **Within one working day, review.** List what is owed:
   ```sql
   SELECT id, requester, tenant_id, permissions, reason, starts_at, expires_at, revoked_at
   FROM identity.privileged_grant WHERE kind = 'break_glass' AND reviewed_at IS NULL ORDER BY requested_at;
   ```
   Compare with the actions in `app.security_event` for that actor and window (RB-10), then:
   `UPDATE identity.privileged_grant SET reviewed_at = now() WHERE id = '<grant id>';`
4. A review that is never done is **not** detected by the platform. Put the query in a weekly check.

## RB-06 Rotate the tenant-token signing key (Phase 5 key store)

**Tooling now exists:** `tools/db/rotate_key.py`, steps in `deploy/README.md`. Use it instead of the SQL below.

**Who:** the owner of the key store (`mr_verifier`). **Status:** the states and their effect are EXERCISED ("rotation: verify-only still verifies, retired is rejected at once, new key signs"); the key-generation and distribution tooling does **not exist**, so steps 1 and 3 are PROPOSED.

Keys have states `active` (signs and verifies), `verify-only` (verifies only), `retired` (rejected at once). Tokens live 60 seconds, so a routine rotation needs about one minute of overlap.

1. Generate a new 32-byte-or-longer random secret outside the database (never in a repository), and a new `kid` matching `^[A-Za-z0-9_-]{1,64}$`.
2. Insert it as `active`, and set the old key to `verify-only` so tokens in flight still verify:
   ```sql
   -- as mr_verifier
   INSERT INTO app_private.tenant_keys (kid, secret, state) VALUES ('<new kid>', '<secret bytea>', 'active');
   UPDATE app_private.tenant_keys SET state = 'verify-only' WHERE kid = '<old kid>';
   ```
3. Switch the token minting service to the new `kid` and secret. (Nothing automates this yet.)
4. After at least 2 minutes, retire the old key: `UPDATE app_private.tenant_keys SET state = 'retired' WHERE kid = '<old kid>';`

**Suspected key compromise:** skip the overlap. Set the old key to `retired` immediately (every token it signed is rejected at once, including ones in flight), then do steps 1 to 3. Users re-select their tenant; sessions are not affected.

## RB-07 Rotate or retire Keycloak signing keys

**Who:** the Keycloak administrator. **Status:** rotation EXERCISED against a real Keycloak 26.8.1 (`e2e.mjs`: new key active, old cache refused, refresh-and-retry accepted, both keys in the set). Retiring a compromised key is PROPOSED.

Routine rotation: in the admin console add a new RSA key provider with a higher priority, keep the old one passive for at least one token lifetime plus the platform key-cache time (300 seconds), then disable it. The platform refreshes its key set once when it sees an unknown key id, at most once per 30 seconds.

Compromised Keycloak key: disable the key provider at once. Tokens signed by it stop verifying after the platform's cache expires (up to 300 seconds, or sooner on a refresh). Existing platform sessions are **not** tied to ID tokens, so also run RB-01 for affected people if the key may have been used to forge a login.

## RB-08 Keycloak is down or unreachable

**Status:** fail-closed behavior is EXERCISED with fakes and with an unreachable database; a real Keycloak outage has not been staged.

- **Keeps working:** existing platform sessions (they live in PostgreSQL), refresh, logout, and tenant selection for signed-in people.
- **Stops:** new sign-ins (the code exchange fails and the callback answers `sign-in failed`); key refresh. Cached keys are used for up to **3600 seconds** of staleness, then verification fails closed.
- **Do:** restore Keycloak; do not weaken verification to get people in. If an emergency requires access for a named person, use RB-05 for the operator, never a bypass of the provider.
- **After:** check the Keycloak and platform logs for the outage window.

## RB-09 Back up and restore Keycloak

**Status:** PROPOSED, **NOT TESTED**. The test instance uses Keycloak's built-in development database. Before production:

1. Run Keycloak on a dedicated PostgreSQL database, not the platform's database and not the built-in one.
2. Back it up on a schedule with `pg_dump` (or the platform's chosen method) and store the copy outside the server, encrypted.
3. Rehearse a restore into a clean instance, then log in with a test user and confirm `sub` values are unchanged. **The `sub` must survive a restore**: the platform links people by it (`identity.external_identity`), and a changed `sub` means nobody can sign in.
4. Record the realm export (`kc.sh export`) with secrets removed, so the settings in document 04 can be rebuilt.

## RB-10 Investigate suspicious activity

**Status:** the queries are EXERCISED by the tests that create the same data.

- **Membership, role and delegation changes by people or agents:**
  ```sql
  SELECT id, occurred_at, event_type, actor_principal, subject_membership, on_behalf_of, detail
  FROM app.security_event ORDER BY id DESC LIMIT 100;   -- through the application role with a token holding security_event.read
  ```
  `on_behalf_of` names the initiators when an agent acted. Events are append-only, even for a superuser.
- **Changes made outside the application** (owner role, repairs, first administrator):
  ```sql
  SELECT at, db_user, session_user_name, table_name, operation, tenant_id, row_id, detail FROM identity.admin_change ORDER BY id DESC LIMIT 100;
  ```
  It names a database user, not a person. It is as trustworthy as database role discipline.
- **Denied attempts:** `event_type = 'access.denied'`. **Limit:** only recorded when the application calls `recordDenial`; one event per person, permission and outcome per minute. Absence of an event is not proof of absence of an attempt.
- **Sessions:** `SELECT id, principal_id, assurance, issued_at, last_seen_at, revoked_at FROM identity.session WHERE principal_id = '<id>' ORDER BY issued_at DESC;` A replayed refresh token revokes the whole session; look for sessions revoked without a logout.
- **Not recorded anywhere yet:** successful and failed sign-ins, token refreshes, session creation, and the privileged-grant lifecycle as events (the grant table keeps its own timestamps). See R13.

## RB-11 Sign-in flood or abuse

**Status:** the limiter and its bounds are EXERCISED with a loopback server; not tested under load.

The sign-in routes are limited per remote address and route (default 30 per minute), with answers `429`. The limiter and the pending-login store are in memory and per process: a restart clears them, and several server instances each keep their own counts. Behind a proxy, the address seen is the proxy's unless the deployment passes the real client address; configure and test that before relying on the limit. If the pending-login store fills (5000 entries), new logins get `503 try again later` rather than evicting someone mid-login; the entries expire after 10 minutes.

## RB-12 Create the first administrator of a tenant

**Tooling now exists:** `tools/db/bootstrap.py`, steps in `deploy/README.md`. Use it instead of the SQL below; `mr_owner` cannot run step 2 (forced row security), a superuser is needed.

**Who:** the owner, once per tenant, because no one yet holds `membership.invite`. **Status:** the SQL is the same the test fixtures use (EXERCISED); the owner-role change is logged in `identity.admin_change` (EXERCISED).

```sql
-- 1. as mr_identity: the person must already exist as a principal linked to their Keycloak subject
INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id;
INSERT INTO identity.external_identity (principal_id, provider, subject) VALUES ('<principal id>', 'keycloak', '<keycloak user id>');
-- 2. as the owner role: membership, then the first role (granted by the membership itself, because nobody else can grant it)
INSERT INTO app.membership (tenant_id, principal_id, status) VALUES ('<tenant id>', '<principal id>', 'active') RETURNING id;
INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) VALUES ('<tenant id>', '<membership id>', 'tenant_admin', '<membership id>');
```

Record who approved this, with a ticket id, in the change log of the deployment. After this the administrator invites others through the application. **Open problem:** an invitee cannot accept their own invitation (the ceiling rule forbids changing your own membership); the invitation flow is an owner decision and is not built.

---

## What would make these runbooks executable

1. A named on-call owner and a way to be paged. None exists.
2. A rehearsal of RB-01, RB-02, RB-04, RB-05 and RB-06 by a person other than the author, in a non-production environment.
3. A tested Keycloak restore (RB-09).
4. Audit events for sign-in, refresh and grant lifecycle, so RB-10 can answer "who signed in" (R13).
