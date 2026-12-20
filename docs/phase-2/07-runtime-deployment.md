# Runtime and Deployment Architecture

| Field | Value |
|---|---|
| Document ID | P2-D14, D15 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | ADR-017, ADR-027 |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverables 14 and 15; directive §17. Costs are relative judgements; nothing is priced.

## 1. Distinctions

| Kind | Instances | Meaning |
|---|---|---|
| Logical subsystem | S1 to S12 | A responsibility grouping |
| Bounded context | BC-01 to BC-15 | Language and data ownership |
| Deployable application | Web client; server image | What is released |
| Runtime process | API, worker, dispatcher, migrator job, verifier job | What runs, with which role |
| Infrastructure resource | PostgreSQL, object storage, secret and key service, telemetry backend | What is provisioned |
## 2. Runtime model (14)

| Process | Work | Database role | Credentials | Scaling |
|---|---|---|---|---|
| API | Requests, webhooks, synchronous reads | Application role under RLS | Read-only provider, model | Horizontal; stateless |
| Worker | Events, workflows, execution, verification, ingestion | Worker role under RLS | Read and write provider, model | Horizontal; per-connector limits |
| Outbox dispatcher | Claim events | Envelope columns only, all tenants | None | Single leader or partitioned claims |
| Migrator job | Schema changes | Owner role, not used at run time | None | Once per release |
| Ledger verifier job | Verify chains, export checkpoints | Read-only ledger role | Checkpoint store write | Scheduled |

- **Message infrastructure:** outbox in PostgreSQL; no broker.
- **Cache:** none required initially; any cache key starts with tenant ID.
- **AI gateway:** a module, not a deployment.
- **Object storage:** attachments and source documents, tenant-prefixed, scanned before use.
- **Administration:** a separate route group with stronger authentication, same process.
- **Shutdown:** stop claiming, finish or release leases within the grace period; a killed step is recovered as in `14-distributed-failure.md`.

## 3. Environments (17.1)

| Environment | Shape | Secrets | Data | Promotion |
|---|---|---|---|---|
| Development | Local containers, fakes | Developer secrets only | Synthetic only | None |
| Test (CI) | Ephemeral database | No production secrets | Synthetic only | Gate for merge |
| Staging | Production-like | Own secrets, provider sandboxes | Synthetic or approved anonymized | Gate for release |
| Production | Customer service | Own account, managed secrets | Real | Change-controlled |

The same image is promoted. Migrations run as a separate step before the release, backward compatible with the previous version, so application rollback does not require schema rollback. Production data is never copied to lower environments.

## 4. Topology alternatives (15)

| Option | Latency | Availability | Residency | Consistency | Cost | Disaster recovery | Complexity |
|---|---|---|---|---|---|---|---|
| Single region, multi-zone | Low within region | Survives a zone; region loss is an outage | One location, simple | Single strong database | Lowest | Restore from backup | Low |
| Single region plus restore-ready second region | Same | Faster region recovery | Backups cross a border unless the second region is in-country | Unchanged | Low to medium | Rehearsed restore | Medium |
| Multi-region active-passive | Same | Higher | Per-region placement needed | Replication lag; failover may lose recent writes | High | Failover runbook | High |
| Multi-region active-active by tenant home | Lower for distant users | Higher | Best residency fit | Cross-region control plane consistency | Highest | Complex | Very high |

**Proposed:** single region, multi-zone. Backups go to a second location **only if** the residency rules allow it; the jurisdictions are unknown (OD-09). A region attribute on each tenant keeps later placement possible. Multi-region needs a business and regulatory case (Program VII).
