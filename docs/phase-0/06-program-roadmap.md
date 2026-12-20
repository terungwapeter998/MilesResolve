# Eight-Program Master Roadmap, Dependencies and Gates

Deliverables 25, 34 and 35. Charters and phase breakdowns (26–33) are in `programs/`. Status: **PROPOSED**. No dates are estimated.

## 1. Master roadmap

| Program | Title | Phases | Charter |
|---------|-------|--------|---------|
| I | Constitution, mission, architecture governance | 1–4 | `programs/program-1.md` |
| II | Core platform, identity, data integrity | 5–8 | `programs/program-2.md` |
| III | Customer context, knowledge, AI | 9–14 | `programs/program-3.md` |
| IV | Decision authority, policy, execution | 15–19 | `programs/program-4.md` |
| V | Product, human operations, integrations | 20–25 | `programs/program-5.md` |
| VI | Governance, reliability, operations | 26–28 | `programs/program-6.md` |
| VII | Global platform and ecosystem | 29 | `programs/program-7.md` |
| VIII | Independent assurance and certification | 30 | `programs/program-8.md` |

## 2. Program dependencies

```text
I ─▶ II ─▶ III ──▶ IV ─▶ V ─▶ VIII
     │      └──────────────▲
     └─▶ VI (constraints from the start; completion before production) ─▶ VIII
                VII: only on demonstrated business and regulatory need
```

**Critical path to a first verified human-approved action:**
1 → 2/3/4 → 5 → 6 → 7 → 8 → 9 → 15 → 16 → 17 → 18 → 19 → 20 → 21.
Phases 10–14 join for AI assistance: 12 → 14 (harness) → 10, 11 → 13. A read-only slice needs only 1–12, 14 and parts of 20–22.

## 3. Cross-phase dependencies the program order hides

These are the findings that change sequencing (OD-05).

| ID | Problem | Treatment |
|----|---------|-----------|
| D-1 | Phase 18 (gateway) needs connector contracts and credential custody from Phase 22 | Phase 18 delivers the connector port, credential custody and one adapter; Phase 22 generalises |
| D-2 | Phase 16 approvals need a user interface from Phase 21 | Phase 16 delivers the approval API and a minimal screen |
| D-3 | Phase 6 and later need audit records before Phase 19 | Phase 7 delivers the append-only audit primitive; Phase 19 adds chaining, reconciliation and retention |
| D-4 | Retention and classification (Phase 26) shape the Phase 7 schema | Classification and ADR-009 are Phase 7 entry criteria |
| D-5 | Observability (Phase 27) cannot be retrofitted | Tracing and structured logging are Phase 4 deliverables |
| D-6 | Residency (Phase 29) affects tenancy | Region attribute in Phase 5; no multi-region work |
| D-7 | Entitlements (Phase 28) touch tenancy | Phase 5 provides quota hooks only |
| D-8 | Evaluation (Phase 14) listed after the features it gates | Harness and first datasets precede Phases 10, 11, 13 |
| D-9 | Ticket entity (Phase 20) is needed by Phases 7 and 8 | Phase 7 defines the minimal case model; Phase 20 adds lifecycle and SLAs |

## 4. Program acceptance and gate matrix

Common exit rule: requirements verified, architecture compliance, tests passing, security and data-integrity validation, failure handling demonstrated, documentation complete, independent review where required, no open critical defect, owner approval (E-04 §18, directive §14). The implementer does not approve.

| Program | Entry criteria | Predecessor evidence | Exit evidence | Allowed in parallel | Prohibited early |
|---------|----------------|----------------------|---------------|---------------------|------------------|
| I | Phase 0 approved | Phase 0 report | ADR-001/002/011 approved; CI gates proven to block a bad change | Phases 2, 3, 4 | Product features |
| II | I exit | CI, threat model | Two-tenant adversarial suite, authz matrix tests, constraint tests, duplicate/replay tests | 6 with 7 once tenant model is fixed | Any external write |
| III | II exit | Isolation and ingestion proof | Evaluation reports meeting thresholds; cross-tenant retrieval tests; containment tests | 9, 11, 12 | Any write tool for agents |
| IV | II exit; III contracts for IF-06 | Identity, data, events | Bypass, tamper, crash, duplicate, lost-response tests; ledger tamper test | 15–16 with III | Autonomy above L3; production writes |
| V | IV exit for write features; II–III for read features | As above | End-to-end slice on development store; usability and accessibility checks | Read-only UI with IV | Connectors bypassing the gateway |
| VI | Constraints apply from I; formal entry after V slice | Running system | Restore and disaster drills, SLO data, privacy request walkthrough, metering reconciliation | Alongside V | Compliance claims |
| VII | VI exit and a documented business and regulatory case | Residency need | Regional isolation and residency tests | API governance design | Multi-region build without the case |
| VIII | Feature freeze of the candidate; independent assessor appointed | All exit evidence | Verification and security reports, risk disposition, owner decision | None for the assessed build | Self-certification |

**Integration gates**

| Gate | Between | Proves |
|------|---------|--------|
| IG-1 | II → III, IV | No cross-tenant path in API, worker, cache or retrieval scaffold |
| IG-2 | III → IV | Intelligence modules cannot reach the gateway |
| IG-3 | IV → V | A forged or altered authorized action is rejected |
| IG-4 | V → pilot | End-to-end verified outcome on a development store; emergency stop works |
| IG-5 | VI → VIII | Restore from backup with ledger chain verification |

**Owner approval points:** Phase 0; each program entry and exit; every ADR; every autonomy promotion; every production connector write scope; launch.

**A pilot with real customer data** needs IG-1 to IG-4, the privacy baseline, backup restore evidence and a security review. It is not production certification.

## 5. Crosswalk: approved 24-phase roadmap to the 30 phases

| E-04 phase | Now in |
|------------|--------|
| 1 Constitution | 1 |
| 2 Architecture | 2 |
| 3 Security and threat model | 3 |
| 4 Engineering environment | 4 |
| 5 Multi-tenancy | 5 |
| 6 Identity and access | 6 |
| 7 Core data | 7 |
| 8 Interaction gateway and events | 8 |
| 9 Identity resolution and context | 9 (conversation understanding split to 10) |
| 10 Knowledge | 11 |
| 11 Model gateway and evaluation | 12, 14 (orchestration in 13) |
| 12 Decision, policy, workflows | 15, 17 |
| 13 Support and triage | 20 |
| 14 Workspace, portal, command center | 21 (customer portal: 24) |
| 15 Integration fabric | 22 |
| 16 Governed resolution, execution, approval | 16, 18, 19 |
| 17 Outcome intelligence | 25 |
| 18 Governance and compliance | 26 (configuration governance: 23) |
| 19 Observability, SRE, DR | 27 |
| 20 Administration, billing, metering | 28 |
| 21 Global infrastructure and residency | 29 |
| 22 Developer platform and marketplace | 29 |
| 23 Audit and certification | 30 |
| 24 Launch, scaling, evolution | 30 covers the launch decision only. **Continuous evolution has no home** (OD-02) |

## 6. Allocation of the 15 approved capability areas (E-05)

| # | Capability | Primary phase | Also |
|---|------------|---------------|------|
| 01 | Verified Resolution Contract Engine | 17 | 1, 7, 18, 20 |
| 02 | AI Action Safety Kernel | 18 | 3, 13, 15, 16 |
| 03 | Simulation and Replay Laboratory | 14 | 4, 17, 18 |
| 04 | Risk-Adaptive Autonomy | 16 | 14, 23 |
| 05 | Customer Identity and Context | 9 | 8 |
| 06 | Knowledge and Policy Lifecycle | 11 | 15, 26 |
| 07 | Human Operations and Exceptions | 21 | 16 |
| 08 | Connector Certification | 22 | 18 |
| 09 | Resolution Intelligence and Economics | 25 | 28 |
| 10 | Enterprise Onboarding | 23 | 5, 28 |
| 11 | Multilingual Intelligence | 10 | 11, 14, 24 |
| 12 | Predictive Operations | 25 | 9 |
| 13 | Reliability and Recovery Intelligence | 27 | 17, 19 |
| 14 | Governance and Compliance Intelligence | 26 | 6, 19 |
| 15 | Developer and Ecosystem Intelligence | 29 | 22 |
