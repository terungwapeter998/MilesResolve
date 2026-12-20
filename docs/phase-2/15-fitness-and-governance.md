# Fitness Function Catalogue and Architecture Governance

| Field | Value |
|---|---|
| Document ID | P2-D43, D44 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | ADR-029 |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverables 43 and 44; directive §20. **None of these runs today: there is no code and no CI.** The phase column says where each must be built. A rule is not "enforced" until it has been seen to fail on a deliberate violation.

## 1. Fitness functions (43)

| Rule | Invariant enforced | Detection | Where | Severity | Failure action | Build in |
|---|---|---|---|---|---|---|
| FF-01 | Modules import only allowed modules, via their api (ADR-019) | Dependency rule tool on the module map | CI | Blocker | Fail build | I-4 |
| FF-02 | No circular module dependencies | Graph check | CI | Blocker | Fail build | I-4 |
| FF-03 | Intelligence cannot reach execution or workflow (INV-003) | Transitive dependency check | CI | Blocker | Fail build | I-4 |
| FF-04 | Decision code cannot reach AI modules (INV-003) | Transitive dependency check | CI | Blocker | Fail build | I-4 |
| FF-05 | SQL touches only the owning schema (ADR-020) | Query and migration lint; test run logging schema per module | CI | High | Fail build | II-7 |
| FF-06 | Domain layer has no framework or I/O imports | Import lint | CI | Medium | Fail build | I-4 |
| FF-07 | Every tenant table has tenant_id, forced RLS and tenant keys (INV-001) | Catalogue query on a migrated database | CI | Blocker | Fail build | II-5 |
| FF-08 | Every route and job declares a permission (INV-002) | Route and job registry test | CI | Blocker | Fail build | II-6 |
| FF-09 | Cross-tenant requests are refused (INV-001) | Two-tenant suite generated from the registry; unlisted path fails | CI | Blocker | Fail build | II-5 |
| FF-10 | No secrets in source | Secret scanner | CI and pre-merge | Blocker | Fail and rotate | I-4 |
| FF-11 | Dependencies are pinned and scanned | Lockfile and scanner | CI | High | Fail above threshold | I-4 |
| FF-12 | Provider hosts only through adapters and allow-list (INV-015) | Lint on HTTP clients; egress test | CI and runtime | High | Fail build; block call | V-22 |
| FF-13 | Write credentials load only in the worker (ADR-017) | Process start test per role | CI | Blocker | Fail build | IV-18 |
| FF-14 | Tools are registered and read-only unless approved (INV-015) | Registry test | CI | Blocker | Fail build | III-13 |
| FF-15 | Migrations are versioned and applied ones unchanged | Checksum check | CI | High | Fail build | II-7 |
| FF-16 | Required constraints exist: open intent, event and message uniqueness (INV-007) | Catalogue assertions | CI | Blocker | Fail build | II-7 |
| FF-17 | No breaking REST change without a new version | OpenAPI diff | CI | High | Fail build | II-8 |
| FF-18 | Event schemas stay compatible | Schema compatibility check | CI | High | Fail build | II-8 |
| FF-19 | Every published event and interface has a contract test | Registry versus tests | CI | High | Fail build | II-8 |
| FF-20 | Only the gateway calls execute; calls require an intent key (INV-007) | Dependency rule and simulator duplicate test | CI | Blocker | Fail build | IV-18 |
| FF-21 | Only the verifier sets verified (INV-009) | Database permission or code-path test | CI | Blocker | Fail build | IV-18 |
| FF-22 | Retries and queues are bounded (INV-016) | Configuration schema requires limits | CI and runtime | High | Fail build; alert | IV-17 |
| FF-23 | Stuck states raise alerts (MRS-REL-012) | Alert test on seeded old state | CI and staging | High | Block release | IV-17 |
| FF-24 | Each process has health checks, telemetry and graceful shutdown | Process test | CI | Medium | Fail build | I-4 |
| FF-25 | Every alert has a runbook and owner (MRS-OPS-016) | Registry check | CI | Medium | Fail build | VI-27 |
| FF-26 | Ledger chain verifies (INV-011) | Verifier job | Runtime | Blocker | Halt actions for tenant | IV-19 |
| FF-27 | Frontend holds no authoritative rule | Review checklist; no import of domain modules by web | Review and CI | High | Block merge | V-21 |

**Evidence** for each: the CI run or job record for the released commit. **Exemption:** written request naming the rule, reason, compensating control, owner and expiry date (90 days at most); approved by the Project Owner; listed in the repository. No exemption for FF-03, FF-04, FF-07, FF-09 or FF-13.

## 2. Governance and change control (44)

1. An architectural change is one that alters a module dependency, data owner, authority, contract version, process or trust boundary.
2. It needs an ADR (new or superseding) and, if it touches the constitution, the amendment procedure in `docs/phase-1/05a-amendment-procedure.md`.
3. The module map in `04-system-architecture.md` changes in the same commit as the code.
4. Changes to authority, tenant isolation, AI containment, execution or evidence need an independent reviewer.
5. Phase 0 and Phase 1 documents change only under their own change control.
6. Each program entry reviews the ADRs it depends on.
7. Disagreements are recorded in the ADR with the dissenting view.
