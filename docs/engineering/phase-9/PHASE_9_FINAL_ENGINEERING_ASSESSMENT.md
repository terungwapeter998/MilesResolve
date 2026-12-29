# Final assessment (interim)

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

## Update, 2026-12-28

**The text below this section describes an earlier, uncommitted state and is kept as the record of it.** Read it with these
corrections. This update re-runs tests and checks what exists; it does not re-assess the gates, and the disposition has not
been changed.

- The work is committed.
- Built since the gates were judged, so these reasons for failure no longer hold: customer retention (G23: a tenant setting,
  applied by the worker), erasure of an erased customer's message content unless it is held (G23), identity metrics and alert
  rules (G24: `mr_identity_*`, `deploy/alerts.yml`). The console and reassignment after a reversed merge exist and have
  database tests.
- Results on the development machine (Windows, PostgreSQL 16, Node 24): @@RESULTS@@
- Still open: performance has not been measured (G25); no independent review; this update did not run the containers, Linux,
  hosted CI or the console against a real identity provider.

Branch `phase-9-customer-identity` from `e4ec71e`; uncommitted. **Testing was stopped at the owner's request before the final runs, so this assessment is interim and not certification.**

## Last results, and what changed since
| Check | Last result | Changed afterwards |
|---|---|---|
| `run_customer_tests.py` | 19 of 19 | catalogue table moved to `identity_resolution` |
| Broken copy of the migration | 2 expected failures | |
| `npm run verify` | 162 unit, 15 architecture | one matching rule (its 8 rule tests then passed) |
| rls, signed context, tenant registry | 47, 38, 51 passed with the new migrations | the table move |
| identity, data integrity | **failed** (7 and 2), then fixed; **not rerun** | expected lists and the table move |
| event suite | not run on Phase 9 | one expected refusal updated |
| migration runner, processes, performance, Linux | not run | |

**Fixed after those results, from an automated security review; their new tests have not been run:**
operator and maintenance logins could delete sender assertions directly, around holds and erasure records; a
person with only `customer.write` could withdraw the verification of a relationship.

**Added afterwards at the owner's request, and not tested:** message erasure with customer erasure, customer
retention, identity metrics and alerts, the console, and reassignment after a reversed merge. What has been checked:
all migrations load, type checking, the migration linter, the architecture rules and the secret scan. The gate
results below predate this work; G23, G24 and G16 are now NOT_VERIFIED, not FAIL.

## Gates
| Gate | Result |
|---|---|
| G01 forensic, G03 boundaries, G05 technology | PASS |
| G02 dependencies | NOT_VERIFIED |
| G04, G06 to G15, G17 to G22 | NOT_VERIFIED: implemented and last passed as above, final code not rerun |
| G16 reversal | NOT_VERIFIED; limits documented |
| G23 privacy and retention | FAIL: no customer retention; erasure incomplete |
| G24 observability | FAIL: no identity metrics or alerts |
| G25 concurrency and performance | FAIL: performance not measured |
| G26 regression | NOT_VERIFIED |
| G27 documentation | PASS |

## Disposition
**FAIL: PHASE 9 NOT COMPLETE.** To close: run all suites; try the console with a real identity provider; measure performance; independent review.
