# System Requirements and Traceability

> **Phase 1 note (2026-12-20, proposed, pending approval):** SR-01 to SR-44 are superseded by the MRS series (`docs/phase-1/09a-requirements-specification.md`).

Deliverables 36 and 37. Status: **PROPOSED**. Every requirement is NOT_IMPLEMENTED and unverified.

Columns: objective (`02` §2; "Q" is a quality or governance need), component (`03`), phase, verification method. Priority C = critical. Test cases and evidence IDs are assigned when the phase is specified; traceability continues to them then.

| ID | Requirement | Obj | Component / contract | Phase | Pri | Verification |
|----|-------------|-----|----------------------|-------|-----|--------------|
| SR-01 | Constitution, requirements and traceability are a versioned, approved baseline | Q | docs | 1 | | Owner approval record, tag |
| SR-02 | Module dependency rules are enforced automatically | MO-2 | all | 2 | C | Forbidden-import test |
| SR-03 | Each trust boundary has threats with treatment and test | MO-3 | all | 3 | C | Threat review |
| SR-04 | CI blocks failing tests, secrets and vulnerable dependencies; `main` is protected | Q | repository | 4 | C | Planted violations |
| SR-05 | Tenant context comes from authenticated server state and isolates every path | MO-3 | S12, all | 5 | C | Adversarial two-tenant suite |
| SR-06 | Tenants can be provisioned, suspended, deprovisioned with defined data effects | Q | S12 | 5 | | Lifecycle tests |
| SR-07 | Every route and job is denied unless a permission is declared | MO-2 | identity | 6 | C | CI check, matrix tests |
| SR-08 | Privileged and emergency access is time-limited and audited | MO-5 | identity | 6 | C | Expiry and audit tests |
| SR-09 | Critical invariants are database constraints; money is integer minor units | MO-5 | schemas | 7 | C | SQL constraint and static tests |
| SR-10 | Concurrent writes cannot lose or duplicate updates | MO-2 | schemas | 7 | C | Concurrency tests |
| SR-11 | Inbound interactions are authenticated, deduplicated, persisted before processing | MO-1 | S1, IF-02 | 8 | C | Forgery, replay, duplicate tests |
| SR-12 | State change and event publication cannot diverge | MO-5 | IF-03 | 8 | C | Crash injection |
| SR-13 | Uncertain identity is never silently merged | MO-3 | S2 | 9 | C | False-merge set |
| SR-14 | Extracted information carries provenance and uncertainty, per supported language | MO-1 | S3, S6 | 10 | | Evaluation thresholds |
| SR-15 | Retrieval enforces tenant and document access and cites versioned sources | MO-3 | S4 | 11 | C | Cross-tenant and deletion tests |
| SR-16 | Models are reached only through the gateway, with validation and budgets | MO-2 | S5, IF-04 | 12 | C | Dependency and fault tests |
| SR-17 | Sensitive data is sent to providers only under recorded handling rules | Q | S5 | 12 | C | Redaction tests, terms record |
| SR-18 | Agent tools are read-only, schema-bound, tenant-scoped and budgeted | MO-2 | IF-05 | 13 | C | Injection red team |
| SR-19 | AI output cannot produce an authorized action or verification | MO-2 | S6, S7 | 13 | C | Forgery tests (IG-2) |
| SR-20 | Model, prompt and tool changes pass evaluation before promotion | MO-1 | S5 | 14 | C | Degraded-change test |
| SR-21 | Decisions are deterministic, versioned, explainable and fail closed | MO-2 | S7, IF-06 | 15 | C | Replay and property tests |
| SR-22 | Approvals bind to exact parameters, expire and can be revoked | MO-2 | S7, IF-07 | 16 | C | Tamper and expiry tests |
| SR-23 | Emergency stop works at tenant, connector, workflow and action scope | MO-2 | S7 | 16 | C | Stop tests |
| SR-24 | Workflows persist state and recover from crash at any step | MO-1 | S8 | 17 | C | Kill tests |
| SR-25 | Unknown outcomes are reconciled before any consequential retry | MO-2 | S9 | 18 | C | Lost-response simulation |
| SR-26 | Verification needs the resolution contract's evidence, not acknowledgement | MO-1 | S9, IF-10 | 18 | C | No-effect simulation |
| SR-27 | External write credentials are reachable only by the execution gateway | MO-2 | S9, IF-08 | 18 | C | Access policy tests |
| SR-28 | Evidence is append-only, tamper-evident, attributable; no write means no action | MO-5 | S10, IF-09 | 19 | C | Tamper and write-failure tests |
| SR-29 | A case is resolved only when acceptance criteria are met | MO-1 | Case | 20 | C | State machine tests |
| SR-30 | Humans see exact action parameters and true outcome state | MO-2 | web | 21 | C | E2E and usability |
| SR-31 | Core workflows meet WCAG 2.2 AA | Q | web | 21 | | Accessibility audit |
| SR-32 | Connectors pass certification before production, with least scope | MO-2 | S9 | 22 | C | Certification suite |
| SR-33 | Tenant configuration cannot weaken platform invariants | MO-2 | S12 | 23 | C | Negative tests |
| SR-34 | Channel changes preserve identity, consent and history | MO-1 | S1, S2 | 24 | | Continuity tests |
| SR-35 | Metrics have defined, reproducible calculations | MO-4 | S11 | 25 | | Recomputation |
| SR-36 | Retention, erasure and legal hold work without breaking evidence integrity | MO-5 | S12, S10 | 26 | C | Erasure and chain tests |
| SR-37 | SLOs, alerts and runbooks exist for critical paths | Q | S12 | 27 | | Alert drills |
| SR-38 | Restore meets approved RPO and RTO without re-executing actions | MO-2 | all | 27 | C | Restore drill |
| SR-39 | Entitlements and quotas are enforced server-side | Q | S12 | 28 | | Bypass tests |
| SR-40 | Usage metering is idempotent and reconcilable | Q | S12 | 28 | | Reconciliation |
| SR-41 | Tenant data stays in its approved region | Q | deployment | 29 | | Residency tests |
| SR-42 | Public APIs are versioned and compatibility-tested | Q | IF-01 | 29 | | Contract tests |
| SR-43 | Critical requirements are verified independently of implementers | Q | all | 30 | C | Assessor reproduction |
| SR-44 | Launch is a recorded owner decision with risk dispositions | Q | governance | 30 | C | Decision record |

## Non-functional targets

Availability, latency, throughput, RPO, RTO and retention periods are **UNKNOWN**. They need expected volumes and jurisdictions (OD-06, OD-09). The 99.99% in E-07 is not adopted.
