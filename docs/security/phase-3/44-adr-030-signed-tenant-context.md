# ADR-030: Signed, fail-closed tenant context enforced by PostgreSQL row-level security

| Field | Value |
|---|---|
| Document ID | P3-D44 |
| Status | **APPROVED (baseline architecture)** — owner decision 2026-12-20, recorded in 46 (D-1). Earlier status: PROPOSED — READY FOR SIGN-OFF |
| Approval status | Approved by the Project Owner. Independent review outstanding; feedback is tracked as numbered amendments. Experiments E-1 to E-6 remain preconditions for real data. |
| Resolves | SEC-F07 / GAP-03 / SR-01; supersedes the options table in 15 (ADR-030 stub) |
| Created | 2026-12-20 |
| Evidence base | `security/tests/rls/run_rls_tests.py`, re-run 2026-12-20 (41, "Re-verification") |

## 1. Context

OBSERVED: the isolation suite reproduces `HAZARD application role can choose any tenant (SQL injection would too)` and `HAZARD session-level SET leaks into the next transaction`. Row-level security (RLS) is forced and policies are correct, but the tenant is whatever `app.tenant_id` says, and the application role can set it. Any SQL injection, or any code running as `mr_app`, can therefore read any tenant.

The owner-directed approach is a signed token minted at the trusted boundary and enforced in the database with transaction-local settings. **A transaction-local `SET LOCAL app.tenant_id` alone does not close SEC-F07**, because injected SQL can issue its own `SET LOCAL`. The signature must be verified inside the database, so the database trusts only what the key holder minted. This ADR specifies that.

## 2. Decision

1. **Mint.** Only the trusted API/auth boundary, and the job dispatcher acting on stored authorization context, may mint a tenant token. The token is HMAC-SHA256 signed (section 4), lives at most 60 s, and is never persisted or logged.
2. **Claims.** `tid` (tenant UUID), `kid` (key id), `iat`, `exp`, `jti`, `aud` = `mr-db`. `tid` is derived from the authenticated principal's verified membership, never from a client header, parameter, body or cookie.
3. **Carry.** The application opens a transaction and runs `SELECT set_config('app.tenant_token', $1, true)` as its first statement. `true` makes it transaction-local, the same as `SET LOCAL`, with a bind parameter. Session-level `SET`, `set_config(..., false)` and `ALTER ROLE ... SET` for this setting are prohibited and are lint failures.
4. **Verify in the database.** `app.current_tenant()` stops reading a plain `app.tenant_id`. It reads `app.tenant_token`, checks signature, `kid` status, `aud`, `iat`/`exp` and a well-formed `tid`, and returns the UUID. **Any failure raises an exception. It never returns NULL, an empty value or a default.** Existing policies keep the predicate `tenant_id = app.current_tenant()`, so the catalogue check stays valid.
5. **Exclusive path.** No other function, setting or role may establish a tenant. The plain `app.tenant_id` setting is removed from the product schema.

## 3. Failure modes (all reject; none degrade)

| Condition | Behaviour |
|---|---|
| Token missing, empty or not set in this transaction | Exception; statement fails; no rows |
| Malformed token or `tid` | Exception |
| Signature invalid, wrong key | Exception |
| `kid` unknown or retired | Exception |
| `exp` passed, or `iat` more than 5 s in the future | Exception |
| `aud` not `mr-db` | Exception |
| Verification function unavailable or erroring | Query fails (closed) |
| Tenant suspended or terminated | Minter refuses to mint; existing tokens die within 60 s; the revoke control in section 5 ends them at once |
| Session-level token set by injected SQL | Token still needs a valid signature and expires in 60 s; pooler reset (section 6) clears it; see residual R-2 |

## 4. Algorithm choice

HMAC-SHA256 (pgcrypto `hmac()`), with a `kid` for rotation. Chosen because verification inside PostgreSQL needs no extension beyond `pgcrypto`.

Ed25519 would be preferable, since the database would hold only a public key and its compromise could not mint tokens. It is **DEFERRED**: PostgreSQL 16 has no built-in verifier and none has been evaluated. Revisit at experiment E-6.

**Consequence of HMAC:** the database holds the verification secret. Anyone who can read it can forge any tenant. So:

- Keys live in `app_private.tenant_keys`, with no grants to `mr_app`, `mr_dispatcher` or any runtime role.
- One `SECURITY DEFINER` function, owned by a dedicated `mr_verifier` role (no BYPASSRLS, no tenant-table grants), reads them. Its `search_path` is pinned to `pg_catalog, app_private`, `EXECUTE` is granted only to runtime roles, and it returns only a verified UUID or raises.
- **This is a deliberate, narrow exception to the existing catalogue check `no security definer function`.** The check must change to an allowlist of exactly this function, owned by `mr_verifier`. Changing the check is part of the implementation and needs review, not a quiet edit.

## 5. Key rotation and revocation

- Key states: `active` (signs and verifies), `verify-only`, `retired` (rejected).
- Planned rotation: add a new key `active`; switch minters; leave the old key `verify-only` for at least token TTL plus skew (65 s, so a few minutes); then `retired`. Rotation interval is a **PROPOSED** 90 days, for owner confirmation.
- Emergency revocation: set the `kid` to `retired`. Every token under that key fails at the next statement, with no wait for expiry.
- Each key's secret is at least 32 random bytes from a CSPRNG, and is held by the minter and the database only. It is never in source, images or client bundles (27). Custody standard: 46 (D-2); store product not selected.
- Key creation, state change and verification-failure counts are security events (33).

## 6. Connection-pooling safety (PgBouncer transaction mode)

- The token is set with `set_config(..., true)`, so it ends at COMMIT or ROLLBACK and cannot ride a pooled server connection into another client's transaction. The suite already shows session-level `SET` leaking (hazard reproduced) and must add the transaction-local variant as a passing test.
- Tokens must never travel as a startup parameter or `options=`; PgBouncer transaction mode does not track them.
- Prepared statements: use PgBouncer 1.21+ protocol-level prepared statements, or no server-side prepare. No `PREPARE` that embeds a tenant.
- Set `server_reset_query = DISCARD ALL` with `server_reset_query_always = 1`, so a session-level setting injected by an attacker cannot survive to the next client. This is a PgBouncer setting and is **UNKNOWN** until tested (E-2).
- No advisory locks, `LISTEN` or temp tables across transactions.

## 7. What this does and does not give

- **Closes:** forging another tenant through injected SQL, a forged header, or a code path that skips minting, unless the attacker has a key.
- **Does not close:** a compromise of the minter or of the verification key (forge any tenant); an injection that replays a valid token for its own tenant, which grants nothing new; a superuser or table owner (separate controls, 15); wrong `tid` selection by buggy minter code, which belongs to authorization (20).
- It does not replace parameterized queries, the catalogue checks or least-privilege roles.

## 8. Alternatives

| Option | Verdict |
|---|---|
| A. Plain `SET LOCAL app.tenant_id` + parameterization | Rejected as sole control: the hazard is reproduced; injection forges any tenant |
| B. Signed token verified in policy (this ADR) | **Selected** |
| C. Role per tenant | Rejected: role growth; the app can still switch roles |
| D. Database per tenant | Not the default; kept as a dedicated-tenant option (13) |
| Ed25519 verification | DEFERRED (E-6) |

## 9. Preconditions before enabling for real customer data

Unproven until each passes and is recorded in 35. None is run yet.

| ID | Experiment | Pass condition |
|---|---|---|
| E-1 | Add verification and all section 3 cases to `run_rls_tests.py` | Forged, expired, missing, wrong-kid, wrong-aud, rolled-back and tenant-swapped tokens all rejected; the "can choose any tenant" hazard becomes a rejected case |
| E-2 | Real PgBouncer in transaction mode, concurrent clients on different tenants | No cross-tenant row, no leaked token, with and without the reset setting |
| E-3 | Performance: `current_tenant()` is `STABLE` but PostgreSQL may run it per row | Measured cost on a table of realistic size; if per-row, redesign (for example an initplan form) and re-check the policy text rule |
| E-4 | Definer function hardening review (search_path, grants, error text leaks no key material) | Catalogue allowlist check passes; manual review |
| E-5 | Rotation drill: add, switch, verify-only, retire, emergency revoke | No valid token rejected during planned rotation; revoked token rejected at once |
| E-6 | Ed25519 option evaluation | Written result; adopt or reject |

## 10. Dependencies and open items

- A trusted authentication boundary to mint tokens does not exist yet (Program II). Until it does, this ADR can be tested only with a test minter.
- Key custody standard: decided in 46 (D-2). The managed secret store/KMS product is not yet chosen (ADR-014).
- Independent review of this ADR: OPEN — REQUIRED BEFORE PRODUCTION (Gate 18).
- Updates required once approved: 15 (replace stub), 37 (SR-01), 39 (F07 row), 04 (GAP-03), 36 (fitness function for the definer allowlist).
