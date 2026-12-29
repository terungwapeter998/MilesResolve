# Proposed First Application-Code Milestone: ADR-030 Tenant Context (M-TC1)

| Field | Value |
|---|---|
| Document ID | P3-D47 |
| Status | APPROVED to start under option (a) on 2026-12-20 (46 D-7, waiver W-1 in 38) |
| Created | 2026-12-20 |
| Implements | ADR-030 (44, APPROVED), experiment E-1, and part of E-4 |

## 1. Scope: smallest coherent change

One library plus one SQL migration. No HTTP server, no identity provider, no business tables.

1. **Mint and verify (TypeScript).** `mintTenantToken({tenantId, kid, key, now})` returns a token with claims `tid, kid, iat, exp, jti, aud=mr-db`; lifetime capped at 60 s; refuses a non-UUID `tid`. A TypeScript `verifyTenantToken` exists only for tests and parity checks; the database is the authority.
2. **Transaction wrapper.** `withTenant(pool, token, fn)`: `BEGIN`, then `SELECT set_config('app.tenant_token', $1, true)` (bind parameter; equivalent to `SET LOCAL`) as the first statement, run `fn`, `COMMIT`; `ROLLBACK` on any error; no nesting; no use outside a transaction. Session-level settings are never issued.
3. **Database side (SQL migration).** `pgcrypto`; `app_private.tenant_keys` with no runtime grants; role `mr_verifier`; one allowlisted `SECURITY DEFINER` `app.current_tenant()` that verifies signature, `kid` state, `aud`, `iat`, `exp` and raises on every failure. Existing policies stay `tenant_id = app.current_tenant()`.
4. **Key loading.** `CURRENT_KEY_ID` and `PREVIOUS_KEY_ID` from environment (from `.env.local` locally, per 46 D-2); `.env.example` with names only.
5. **Guard.** A lint or test that fails on `SET app.`, `set_config(..., false)` for `app.*`, and string-built SQL near the wrapper.

## 2. Prerequisites and the waiver this needs

Phase 2 (docs/phase-2/20-program-mapping.md) lists prerequisites before any implementation: independent review of Phases 1 and 2; ADR-001, ADR-002, ADR-011 and ADR-029 approved; module rules running in CI. **None is met.** ADR-002 (TypeScript with NestJS) is still PROPOSED. Choose one before starting:
- (a) Approve ADR-002 as proposed (TypeScript; library without NestJS at this stage), and record a time-boxed waiver for the rest, in 38, limited to this library under `libs/tenant-context/`, or
- (b) Keep M-TC1 as a spike outside the product tree (`security/spikes/tenant-context/`), not reusable until the prerequisites are met.

Without one of these, starting code would contradict the approved Phase 2 text.

## 3. Tests (all must pass; written before the code)

Unit: valid mint and verify; tampered payload; wrong key; expired; not-yet-valid (`iat` more than 5 s ahead); unknown `kid`; non-UUID `tid`; wrong `aud`; lifetime above 60 s refused; no secret in any error text.

Integration against the throwaway cluster used by `run_rls_tests.py` (extend that harness, do not fork it):
- Tenant A token reads only A rows; B rows invisible; insert with B `tenant_id` fails.
- Missing, empty, forged, expired, retired-key and swapped-`tid` tokens: statement raises, zero rows, never an empty result.
- The existing hazard "application role can choose any tenant" is converted to a rejected case: `SET LOCAL app.tenant_id` has no effect.
- Token set in a transaction that rolls back is absent in the next transaction on the same connection; the session-level variant is shown to leak or be rejected by expiry and signature.
- Rotation: `PREVIOUS_KEY_ID` token verifies; after retirement it is rejected; the new key signs.
- Catalogue check now allowlists exactly one definer function owned by `mr_verifier`, and still flags any other.
- Verifier role has no tenant-table privileges and `mr_app` cannot read `tenant_keys`.

## 4. Out of scope (separate milestones)

Real PgBouncer test (E-2), per-row performance (E-3), full definer hardening review (E-4), rotation drill beyond the tests above (E-5), Ed25519 (E-6), authentication, HTTP middleware, key-store integration.

## 5. Exit evidence

Raw command output and timestamps in 35 and 41; findings from this milestone entered in 40; SR-01 and GAP-03 stay open until E-2 to E-6 are complete; independent review of the code requested (Gate 18).

## 6. Risks

HMAC key held in the database (44 section 4); definer function is a new high-value target; library may be rewritten if ADR-002 changes the language; the milestone tests only a test minter because no trusted authentication boundary exists yet.
