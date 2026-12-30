# Phase 12 — Risks

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

| ID | Risk | Severity | Treatment |
|---|---|---|---|
| R1 | No provider ever called: wire formats may be wrong | High | probe and evaluate with keys |
| R2 | No independent review | High | arrange one |
| R3 | Budget and claim races untested in parallel | Medium | write a parallel test |
| R4 | Names and free identifiers reach providers | Medium | owner decision on redaction scope |
| R5 | Provider retention unverified | Medium | contracts |
| R6 | No platform-wide spend cap | Medium | provider-side limits |
| R7 | One operator can change models alone | Medium | two-person step, not built |
| R8 | Breaker per process | Low | share it if workers multiply |
| R9 | No egress restriction | Medium | deployment |
| R10 | Invoices not reconciled | Medium | monthly manual check |
| R11 | publish, rollback-route and probe never run | Medium | run before use |
