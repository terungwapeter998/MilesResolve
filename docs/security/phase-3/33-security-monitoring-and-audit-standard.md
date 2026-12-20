# Security Monitoring and Audit Standard

| Field | Value |
|---|---|
| Document ID | P3-D33 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

No monitoring exists. Events below are required once the capabilities exist.

| Event group | Examples | Alert when |
|---|---|---|
| Authentication | Success, failure, MFA change, recovery, session end | Failure bursts, new device for privileged user |
| Access changes | Role, membership, privilege, suspension | Any platform-role change |
| Data access | Sensitive read, export | Volume above tenant baseline |
| Operator access | Grant requested, approved, used, expired | Use without grant |
| Integrations | Credential create, rotate, use | Use from new place |
| Policy and configuration | Policy change, security setting change | Any |
| AI | Tool invocation, rejected proposal | Rejected spike |
| Authorization | Denial | Denial bursts |
| Isolation | Refused-row error, parked tenant mismatch, cross-tenant attempt | **Any: treat as incident** |
| Evidence | Chain verification result | Mismatch |

## Integrity

Separate security events from application logs. Append-only grants and hash chain are designed; anchoring the head outside the database is required before the ledger is called tamper-evident. **"Tamper-proof" is not claimed.** Events carry actor, tenant, time, correlation ID and no content. Retention and read access are restricted; export is recorded.
