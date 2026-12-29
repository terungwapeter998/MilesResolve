# Traceability

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

CC = `customer_check.mjs`, U = unit tests. Results: see the final assessment.

| Requirement | Implementation | Test | Limitation |
|---|---|---|---|
| INV-013, MRS-DAT-001 verified or human only | `rules.ts`, identifier guard, merge checks | U rules; CC no-merge, spoof | |
| MRS-DAT-002 verification level | identifier states | CC verify | no policy engine consumes it yet |
| MRS-DAT-003 source and time per fact | `context.ts` | CC context | |
| INV-001 tenant isolation | row security, keys | CC cross-tenant | no review |
| Namespaces | partial unique indexes | U, CC | |
| Evidence and decisions | evidence, decision tables | CC records | no value snapshot |
| Merge and reversal | `customer_merge` triggers | CC merge, race, interrupted | post-merge data not divided |
| Facts | fact guard | CC facts | |
| Authorization | permissions, `actor()`, `person()` | CC, identity suite | reads checked in code |
| Events | contracts, consumer | CC webhook | no subscriber |
| Erasure | `customer_erasure`, sender trigger | CC erase | not bodies |

Files: `modules/customer/**`, `libs/customer/sql`, `libs/interaction/sql/002`, `libs/events/contracts/customer.*`, `modules/interaction/{domain,application}/sender*`, `ingest.ts`, `apps/worker/consumers.ts`, `modules/identity-access/domain/permissions.ts` and its parity test, `architecture/*.json`, the test suites' expected lists, `db/manifest.txt`, CI workflow.

| Requirement | Implementation | Test (not yet run) | Limitation |
|---|---|---|---|
| Erase a customer's messages, holds excepted | interaction 003, purge | CC erase sweep | linked messages only |
| Customer retention | `customer_retention`, `due()`, worker | CC expiry | off by default |
| Identity metrics and alerts | `stats()`, worker, `alerts.yml` | CC expiry and monitoring | thresholds untuned |
| Review, merge, context interface | `apps/console` | CC console | page never opened in a browser |
| Reassignment after reversal | `customer_reassignment` | CC reassignment | not itself reversible |
