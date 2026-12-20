# Service Identity and Workload Security

| Field | Value |
|---|---|
| Document ID | P3-D22 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

| Workload | Database role | External credentials | Network |
|---|---|---|---|
| API | Application role | Read-only integration credentials; identity provider | Inbound public; outbound allow-list |
| Worker | Application role | Write integration credentials, model provider | No inbound |
| Dispatcher | Dispatcher role | None | Database only |
| Migrator | Owner role, only while migrating | None | Database only |
| Ledger verifier | Read-only verifier role | External anchor write | Database and anchor |

Each workload has its own identity and credential per environment; no sharing across workloads or environments; prefer short-lived platform-issued credentials; rotate and revoke without redeploying code. API and worker share an image and a database role today: a compromise of either reaches the same rows. Splitting the database role is an open improvement.
