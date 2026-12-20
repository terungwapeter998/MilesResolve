# STRIDE Threat Register

| Field | Value |
|---|---|
| Document ID | P3-D08 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

| ID | Boundary | STRIDE | Threat | Mitigation | Residual | Verification |
|---|---|---|---|---|---|---|
| ST-01 | TB-01 | Spoofing | Stolen session or credential | MFA for privileged, rotation, revocation | Medium | Session tests |
| ST-02 | TB-01 | Tampering | Client sends another tenant or resource ID | Tenant from session; ownership check; RLS | Low | SV-01 |
| ST-03 | TB-01 | Information | Object-level authorization missing | Deny by default; per-route permission test | Medium | Route matrix |
| ST-04 | TB-01 | Denial | One tenant floods the API | Per-tenant rate and concurrency limits | Medium | Load test |
| ST-05 | TB-02 | Spoofing | Forged webhook | Signature over raw body; connection binding | Low | Forgery test |
| ST-06 | TB-02 | Repudiation | Replayed event repeats an effect | Event ID store, timestamp window, idempotency | Low | Replay test |
| ST-07 | TB-03 | Information | Injected SQL changes tenant context | Parameterized queries; ADR-030 | High | SV-02 hazard reproduced |
| ST-08 | TB-03 | Elevation | View, function or owner bypasses RLS | Catalogue checks; non-owner role | Low | SV-02 |
| ST-09 | TB-04 | Information | Excess personal data sent to provider | Minimize, redact, contract terms | Medium | Redaction test |
| ST-10 | TB-05 | Elevation | Model output treated as authority | No authority path; decision engine only | Low | INV-003 tests |
| ST-11 | TB-06 | Tampering | Poisoned knowledge | Registered sources, provenance, review | Medium | Poisoning corpus |
| ST-12 | TB-07 | Tampering | Duplicate or altered money movement | Authorization record binds values; one open intent | Medium | Fault injection |
| ST-13 | TB-07 | Repudiation | Effect with no evidence | Evidence before dispatch | Low | Ledger down test |
| ST-14 | TB-08 | Information | Staff browse customer data | Grant with second approver and expiry | High until second person | Expired grant test |
| ST-15 | TB-10 | Tampering | Malicious dependency or workflow change | Pinned actions, lockfiles, review, branch protection | High | Not verifiable yet |
| ST-16 | TB-11 | Spoofing | Forged commit or approval record | Signed commits, protected main | Medium | Signature check |
| ST-17 | TB-12 | Elevation | Dispatcher reads payloads of all tenants | Column grants | Low | SV-02 |
| ST-18 | TB-13 | Information | Backup copy or restore exposes all tenants | Encrypt, restrict restore, record it | Medium | Restore drill |
| ST-19 | TB-14 | Information | Personal data in logs or traces | Allow-listed fields | Medium | Log scan test |
| ST-20 | Ledger | Tampering | Privileged rewrite of evidence | Append-only grants, hash chain, external anchor | Medium | Chain verification |
