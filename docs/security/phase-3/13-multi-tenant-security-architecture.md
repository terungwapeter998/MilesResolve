# Multi-Tenant Security Architecture

| Field | Value |
|---|---|
| Document ID | P3-D13 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

Builds on ADR-003 (shared tables with forced RLS). No arbitrary tenant-count ceiling exists in this design.

## Isolation layers (§7.2)

"I" is the tenant identity source. S = session membership, E = envelope or job row, G = access grant.

| Layer | I | Enforcement point | Failure | Attack | Test | Monitor |
|---|---|---|---|---|---|---|
| Identity | S | Session creation, one tenant | No session | Assertion replay | Audience test | Sign-in events |
| Application authorization | S | Route guard | Deny | Foreign ID | Route matrix | Denials |
| Domain ownership | S | Owning module checks | Deny | Cross-module read | Dependency rule FF | Denials |
| Database | S or E | Forced RLS, roles | No rows | Bypass object | SV-02 | Catalogue check |
| Transaction | S or E | SET LOCAL per transaction | No rows | Pool leak | SV-02 reuse cases | Missing-context errors |
| Background job | E | Worker sets per task | Fail task | Forged payload | Foreign ID job | Job traces |
| Event | E | Dispatcher and consumer | Park | Substitution | Forged envelope | Parked count |
| Workflow | E | Every step reloads under tenant | Stop | Resume as other | Resume test | Step records |
| AI context | S | Context builder | No context | Injection | Canary | Invocation record |
| Retrieval and vector | S | Filter before ranking, RLS | Empty | Nearest neighbour | Leak test | Retrieval record |
| Cache | S | Tenant in key | Miss | Collision | Same ID | Key lint |
| Object storage | S | Tenant prefix, short signed link | Refuse | Path guess, link reuse | Foreign link | Access log |
| Integration credential | Connection row | Credential selection | Refuse | Wrong connection | Cross-tenant use | Attempt entry |
| Analytics | S | RLS on projections | Empty | Aggregate leak | Foreign aggregate | Query log |
| Export | S | Job under tenant context | Fail | Link reuse | Foreign download | Export record |
| Audit and evidence | S | RLS, append only | Deny | Read or alter | SV-02 ledger cases | Chain verifier |
| Administrative | G | Second approver, expiry | Deny | Expired grant | Expiry test | Grant review |
| Backup and recovery | Infrastructure | Restricted restore | No restore | Copy theft | Restore drill | Restore log |
| Observability | Attribute | No content; staff only | Drop field | Data in logs | Log scan | Scanner |
| Operational support | G | Same as administrative | Deny | Standing access | No standing role test | Grant review |

## Shared and dedicated (§7.4)

| Option | Consider when |
|---|---|
| Shared database and schema (default) | Always, unless a condition below is met |
| Schema or partition separation | A table's size or one tenant's load harms others and limits do not help |
| Dedicated database | Contract or law requires separate storage or keys, or independent restore |
| Dedicated infrastructure | Contract requires separate compute or network |
| Dedicated region | Residency obligation established by counsel |
