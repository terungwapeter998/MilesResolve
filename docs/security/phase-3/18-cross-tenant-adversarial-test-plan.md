# Cross-Tenant Adversarial Test Plan

| Field | Value |
|---|---|
| Document ID | P3-D18 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

Suites: SV-01 application, SV-02 database (run), SV-03 worker and event, SV-04 workflow, SV-05 AI and retrieval, SV-06 administrative. Two synthetic tenants with canary values. Every case also runs through administrative paths without a grant.

| ID | Tenant A must not | Paths | State |
|---|---|---|---|
| XT-01 | read records | API, DB | DB path PASS on reference; others NOT VERIFIED |
| XT-02 | modify records | API, DB | DB path PASS on reference; others NOT VERIFIED |
| XT-03 | delete records | API, DB | DB path PASS on reference; others NOT VERIFIED |
| XT-04 | enumerate resources | API | NOT VERIFIED |
| XT-05 | access attachments | API, storage | NOT VERIFIED |
| XT-06 | retrieve knowledge | AI, DB | NOT VERIFIED |
| XT-07 | access conversations | API, AI | NOT VERIFIED |
| XT-08 | access workflow state | workflow, DB | NOT VERIFIED |
| XT-09 | access integration credentials | worker, DB | NOT VERIFIED |
| XT-10 | access analytics | API, DB | NOT VERIFIED |
| XT-11 | access exports | API, storage | NOT VERIFIED |
| XT-12 | access audit evidence | API, DB | NOT VERIFIED |
| XT-13 | influence cache entries | cache | NOT VERIFIED |
| XT-14 | inject events into execution | worker, event | NOT VERIFIED |
| XT-15 | obtain AI context | AI | NOT VERIFIED |

Rule: a suite must include a negative control that shows it detects a leak when isolation is removed. SV-02 has one.
