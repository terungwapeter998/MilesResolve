# Phase 12 upstream dependency verification

Evidence: the database suites in `security/tests/rls/` run on 2026-12-29 against commit `af9d566` (all passed), plus
`npm run verify` and the CI checkers. Hosted CI, containers and Linux have not run.

| Dependency | Classification | Evidence and limit |
|---|---|---|
| Phase 5 tenancy and signed tenant context | VERIFIED_IMPLEMENTED | rls, signed_context, tenant_registry |
| Phase 6 identity, permissions, step-up | PARTIALLY_IMPLEMENTED | identity suite; no service credentials, no sign-in audit |
| Phase 7 data integrity and migrations | VERIFIED_IMPLEMENTED | data_integrity, migration checker, data dictionary |
| Phase 8 events, ingestion, retention | VERIFIED_IMPLEMENTED | event suite |
| Phase 9 customer identity and context | PARTIALLY_IMPLEMENTED | customer suite; assessment has unfilled results |
| Phase 10 interpretation | PARTIALLY_IMPLEMENTED | interpretation suite; no correction, conversations or summaries |
| Phase 11 knowledge | PARTIALLY_IMPLEMENTED | knowledge and console suites; no vector search or folder sync |
| Commercial entitlements (budgets from a plan) | DOCUMENTED_ONLY | tenant sets its own monthly budget |
| Consent or legal basis for disclosure | UNKNOWN | nothing records it; disclosure rests on tenant policy |
