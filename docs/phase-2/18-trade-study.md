# Architecture Trade-Study Report

| Field | Value |
|---|---|
| Document ID | P2-D42 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | ADR-001, ADR-017 |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 42; directive §10. The resulting ADR-001 is approved. Scores run 1 (worst) to 5 (best). **They are engineering judgement by one author, not measurements**, because there is no code, load or team data. Confidence: moderate for transaction and operations criteria, low for scaling, latency and cost.

## Options

- **A Modular monolith:** one release; API and worker processes.
- **B Distributed modular:** modular core plus a separately deployed AI and execution component.
- **C Microservices:** a service and database per domain.
- **D Hybrid:** monolith plus workers plus selected services.

## Weighted model

| Criterion | Weight | A monolith | B distributed modular | C microservices | D hybrid |
|---|---|---|---|---|---|
| Domain cohesion | 5 | 4 | 4 | 2 | 4 |
| Coupling | 5 | 3 | 4 | 4 | 4 |
| Transaction complexity | 8 | 5 | 3 | 1 | 3 |
| Data consistency | 8 | 5 | 4 | 2 | 4 |
| Failure isolation | 6 | 2 | 4 | 5 | 3 |
| Deployment independence | 3 | 1 | 3 | 5 | 3 |
| Tenant isolation | 7 | 4 | 4 | 3 | 4 |
| Security boundaries | 7 | 3 | 4 | 4 | 4 |
| Operational maturity needed | 7 | 5 | 3 | 1 | 3 |
| Observability effort | 3 | 5 | 3 | 2 | 3 |
| Team ownership | 2 | 3 | 3 | 5 | 3 |
| Scaling characteristics | 4 | 3 | 4 | 5 | 4 |
| Latency | 3 | 5 | 4 | 2 | 4 |
| Network dependency | 3 | 5 | 3 | 1 | 3 |
| Infrastructure cost | 5 | 5 | 3 | 1 | 3 |
| Development complexity | 7 | 5 | 3 | 1 | 3 |
| Testing complexity | 6 | 5 | 3 | 1 | 3 |
| Recovery complexity | 5 | 4 | 3 | 2 | 3 |
| Vendor lock-in | 2 | 4 | 3 | 3 | 3 |
| Migration cost from here | 2 | 5 | 4 | 2 | 4 |
| Long-term maintainability | 7 | 4 | 4 | 3 | 4 |

## Sensitivity

| Weighting | A monolith | B distributed modular | C microservices | D hybrid | Highest |
|---|---|---|---|---|---|
| Proposed weights | 4.12 | 3.51 | 2.47 | 3.46 | A monolith |
| All weights equal | 4.05 | 3.48 | 2.62 | 3.43 | A monolith |
| Failure isolation, deployment independence, scaling tripled | 3.72 | 3.56 | 2.97 | 3.43 | A monolith |
| Simplicity criteria removed (operations, development, testing, cost) | 3.85 | 3.67 | 2.92 | 3.6 | A monolith |

## Reading

A is preferred on the proposed weights. The sensitivity rows show how far that depends on them: it is a result about this stage, not a permanent one.

**Evidence that would change it:** measured load showing one workload starving others; a team large enough to own services; a tenant or regulator requiring physical separation; model or retrieval work needing another runtime.

## Extraction criteria

Extract a module only with a written case giving: boundary, reason, its own data, contract, failure benefit, deployment need, owning team, security effect, migration plan, rollback and running cost. Likely first candidates if needed: AI Runtime, ingestion, analytics. No extraction is recommended now.

## Related studies

Tenant isolation options: `12-security.md` §2. Topology: `07-runtime-deployment.md` §4. Technology choices: Phase 0 `05-decisions.md` (qualitative; costs unpriced).
