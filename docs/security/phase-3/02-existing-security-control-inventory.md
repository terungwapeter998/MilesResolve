# Existing Security Control Inventory

| Field | Value |
|---|---|
| Document ID | P3-D02 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

Controls that exist today, as opposed to designed ones.

| Control | Kind | Evidence | Classification | Limit |
|---|---|---|---|---|
| Private repository | Access | Owner statement; API not readable | OBSERVED | Settings unverified |
| Git history hash chain | Integrity | git log | VERIFIED | Unsigned; history can be force-pushed unless protected |
| No secrets in history | Hygiene result, not a control | scan_secrets.py: 0 findings | VERIFIED | Pattern based |
| No product code or dependencies | Absence of attack surface | git ls-files | VERIFIED | Ends when implementation starts |
| Secret scanner | Detective | security/tools/scan_secrets.py | IMPLEMENTED | Runs only when invoked until CI is active |
| Tenant isolation test suite | Verification | security/tests/rls/ | VERIFIED IMPLEMENTATION (test fixture) | Tests a reference schema, not a product |
| CI workflow | Preventive | .github/workflows/security.yml | IMPLEMENTED | Never executed |
| Ignore rules and reporting policy | Preventive, process | .gitignore, SECURITY.md | IMPLEMENTED | Not committed |

**Designed, not implemented (Phase 2):** session handling, authorization, forced RLS, outbox isolation, authorization records, evidence ledger, redaction, egress allow-list, emergency stop. None may be counted as a control.
