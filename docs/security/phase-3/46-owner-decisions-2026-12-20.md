# Owner Governance Decisions, 2026-12-20

| Field | Value |
|---|---|
| Document ID | P3-D46 |
| Status | RECORDED — owner decisions, relayed in the working session and entered by the AI engineering agent |
| Decision authority | Project Owner (lead engineer) |
| Created | 2026-12-20 |
| Scope | Decision log for Phase 3 follow-up; supersedes the "undecided" wording in 15, 24, 25, 27, 37 and 43 where stated below |

Recording a decision is not verification. Where a decision still depends on tests, legal review or a person who has not yet acted, this log says so and the dependency stays open.

## D-1 ADR-030 approved as baseline architecture

- **Decision:** ADR-030 (44) is **APPROVED** as the baseline tenant-context architecture: signed token minted at the trusted boundary, verified inside PostgreSQL, transaction-local carry, fail-closed.
- **Amendments:** External review feedback is tracked as numbered amendments to 44, not as a reopening of the decision.
- **Not changed by approval:** Experiments E-1 to E-6 in 44 section 9 remain preconditions for real customer data. Nothing has been implemented or tested. The one narrow `SECURITY DEFINER` function and the matching change of the catalogue check to an allowlist are part of the approved baseline but need review when built.
- **Effect:** GAP-03 and SR-01 change from "decide" to "mitigate by implementation"; both stay open until E-1 to E-6 pass.

## D-2 Signing-key custody standard (ADR-030)

| Environment | Standard |
|---|---|
| Production | Managed secret store or KMS holds the signing and verification keys. No plaintext key in the repository, container image, CI configuration or CI environment defaults. The product is not chosen; selection stays in ADR-014 (PROPOSED). |
| CI | A fresh random key generated per run and discarded. No stored default. |
| Local development | `.env.local` (gitignored; the `.env.*` rule in `.gitignore` covers it, with only `.env.example` allowed) holds the key. Generate with `openssl rand -hex 32` (32 bytes, the minimum in 44). Commit only `.env.example` with the variable names and no values. |
| Rotation | Dual-key window: `CURRENT_KEY_ID` signs and verifies; `PREVIOUS_KEY_ID` only verifies. Order: add the new key, switch the minter, wait at least the token lifetime plus skew (65 s in 44), retire the old key. Emergency revoke retires a key at once. Mapping to 44: CURRENT = `active`, PREVIOUS = `verify-only`. |

Notes: the database also needs the verification key (44 section 4), so provisioning the key store into `app_private.tenant_keys` is part of the implementation. The key custodian role depends on the second trusted person (D-5). Rotation interval stays at the proposed 90 days, unconfirmed.

## D-3 Primary jurisdiction baseline

- **Decision:** Nigeria, Nigeria Data Protection Act 2023, is the primary initial jurisdiction baseline for engineering. GDPR and other regimes are later expansion targets.
- **Schema requirement:** the tenant record carries `jurisdiction` and `data_region`, and every data store and processor registry records the region. No schema exists yet, so this is a requirement for Phase 7.
- **Limit:** this is an engineering baseline, not a legal finding. Applicability, lawful basis, controller and processor roles, breach-notice periods, cross-border transfer rules and whether the retention figures in D-4 satisfy the Act are **not established**; qualified legal review is still required. No compliance is claimed.

## D-4 Default retention policy (configurable per tenant)

| Data | Default | Notes |
|---|---|---|
| Audit and security logs | 1 year hot, then 7 years archived | Must contain no personal data beyond identifiers (33) |
| Financial, transaction and dispute records | 7 years | Excluded from user-data purge |
| User and operational personal data after deletion | 30-day soft-delete grace, then purge | Excludes records that must be kept by law or by the two rows above |

Rules and open points:
- Defaults are tenant-configurable. A tenant may tighten them; loosening below a legal minimum or beyond platform maximums needs platform approval. Limits are not set.
- Legal hold suspends purge (25).
- Purge reaches derived data, caches, embeddings and exports. Backups age out on their own schedule and are not purged immediately (25).
- **Conflict to resolve in design:** the evidence ledger erases personal data by destroying a per-subject key (ADR-009), while 7-year transaction records may contain the same subject. Which fields are retained in the clear versus erased is undecided; legal review needed.
- This satisfies the requirement that a retention period exist (MRS-GOV-023) as an engineering default. **The rule "no real personal data" (SR-06) stays in force** until the owner separately lifts it; jurisdiction legal review and an implemented purge job are not done.

## D-5 Human-action gates kept open (nothing fabricated)

| Item | Status |
|---|---|
| SEC-F06 second trusted administrator | OPEN — REQUIRED BEFORE PRODUCTION |
| Gate 18 independent reviewer | OPEN — REQUIRED BEFORE PRODUCTION |
| GitHub CLI sign-in and `main` branch protection (45) | PENDING OWNER TERMINAL ACTION |

SR-03 (single administrator, accepted until pilot) is unchanged. The Phase 3 disposition in 43 stays **C. SECURITY FOUNDATION NOT ESTABLISHED**; none of these decisions changes a gate result.

## D-6 Follow-on items created

- Independent review is now also needed for 44 and for D-2 to D-4.
- Phase 2 (docs/phase-2/20-program-mapping.md) lists prerequisites before any implementation: independent review of Phases 1 and 2, approval of ADR-001, ADR-002, ADR-011 and ADR-029 with module rules in CI. ADR-002 (core language) is still PROPOSED. Starting code before those are met needs an explicit owner waiver, recorded as an exception (38). See 47 for the proposed first milestone.

## D-7 M-TC1 started under option (a): ADR-002 approved, narrow waiver (owner: "approved", option (a) chosen)

- **ADR-002 approved:** TypeScript is the core language. NestJS is not adopted by this decision; M-TC1 is a plain library. A Python service remains allowed only on demonstrated need, with no write credentials (Phase 0 ADR-002 wording).
- **Waiver W-1 (see 38):** M-TC1 may proceed before the other Phase 2 implementation prerequisites (independent review of Phases 1 and 2; ADR-001, ADR-011, ADR-029 approval; module rules in CI). Scope: `libs/tenant-context/` and the matching SQL and tests only. Nothing else may be started under it.
- **Result (agent record, same day):** M-TC1 is implemented and its tests pass; evidence in 40. It was built test-first. A scanner false positive (a dummy value named `TOKEN`) was handled by renaming, not suppressing. Waiver W-1 should now be closed or its expiry set by the owner; library is not yet in CI.
- **Closure:** W-1 closed by the owner on 2026-12-20 (D-8).
- **Expiry:** the owner gave no date. Proposed by the agent, for the owner to confirm: W-1 ends when M-TC1 exit evidence is filed, or if any other product code is proposed, whichever is first. Policy rule 4 sets a 30-day default and 90-day maximum for exceptions; a calendar expiry is still needed.

## D-8 Decisions on the Phase 4 first-increment follow-ups (2026-12-20)

The owner answered "all the 4. yes" to: (1) sign in to GitHub, push a branch and read the first CI run; (2) turn on branch protection with required checks `secrets`, `tenant-isolation`, `verify`; (3) close W-1; (4) commit the work. Item 3 is done (38). Item 4 is done on a branch, not on `main`. Items 1 and 2 need the owner's terminal (`gh auth login`); status in Phase 4 doc 42, IMP-10.
