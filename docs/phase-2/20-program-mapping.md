# Program-to-Architecture Responsibility Matrix and Roadmap

| Field | Value |
|---|---|
| Document ID | P2-D47 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | All |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 47; directive §23. Programs are **not independent**: the prerequisite column and the Phase 0 sequencing changes D-1 to D-9 apply. Architecture dependency for every row is the module map in `04-system-architecture.md`.

### Constitution and architecture governance

- **Program (phases):** I (1-4)
- **Prerequisite:** Phase 1 approval
- **Owning bounded context:** BC-15
- **Required interface:** ADR register, module rules
- **Data ownership:** Documents, config
- **Security responsibility:** Change control
- **Verification responsibility:** Fitness FF-01 to 04
- **Integration dependency:** CI
- **Acceptance gate:** I exit: ADR-001, 002, 011 approved

### Tenant and identity foundations

- **Program (phases):** II (5-6)
- **Prerequisite:** I exit; ADR-003, ADR-010
- **Owning bounded context:** BC-01, BC-02
- **Required interface:** IF-15, IF-17
- **Data ownership:** Tenants, users, roles
- **Security responsibility:** Isolation, authentication
- **Verification responsibility:** Two-tenant and matrix tests
- **Integration dependency:** Identity provider
- **Acceptance gate:** IG-1

### Canonical data and event foundations

- **Program (phases):** II (7-8)
- **Prerequisite:** Tenant context; ADR-009 design
- **Owning bounded context:** BC-03, BC-13 primitive
- **Required interface:** IF-02, IF-03, IF-09
- **Data ownership:** Schema ownership
- **Security responsibility:** Evidence atomicity
- **Verification responsibility:** Constraint, replay tests
- **Integration dependency:** Channel sandbox
- **Acceptance gate:** IG-1

### Customer context and intelligence

- **Program (phases):** III (9-10)
- **Prerequisite:** II exit; identity design
- **Owning bounded context:** BC-04, BC-08
- **Required interface:** IF-12
- **Data ownership:** Customers, links
- **Security responsibility:** False-merge control
- **Verification responsibility:** False-merge set
- **Integration dependency:** Commerce read sandbox
- **Acceptance gate:** III exit

### Knowledge and AI infrastructure

- **Program (phases):** III (11-14)
- **Prerequisite:** II exit; evaluation harness first
- **Owning bounded context:** BC-06, BC-07, BC-08
- **Required interface:** IF-04, IF-05, IF-13
- **Data ownership:** Documents, invocations
- **Security responsibility:** Containment, egress
- **Verification responsibility:** Evaluation and red team
- **Integration dependency:** Model providers
- **Acceptance gate:** IG-2

### Deterministic policy and authorization

- **Program (phases):** IV (15-16)
- **Prerequisite:** II exit; ADR-007
- **Owning bounded context:** BC-09
- **Required interface:** IF-06, IF-07, IF-11
- **Data ownership:** Policies, decisions, approvals
- **Security responsibility:** Separation of duties
- **Verification responsibility:** Replay, concurrency, tamper
- **Integration dependency:** Fact sources
- **Acceptance gate:** IG-3

### Durable execution and evidence

- **Program (phases):** IV (17-19)
- **Prerequisite:** Policy; ADR-005 spike; connector port
- **Owning bounded context:** BC-10, BC-11, BC-13
- **Required interface:** IF-08, IF-09, IF-10
- **Data ownership:** Intents, attempts, ledger
- **Security responsibility:** Write credential custody
- **Verification responsibility:** Crash, duplicate, lost-response
- **Integration dependency:** Provider sandbox
- **Acceptance gate:** IG-3

### Customer support product

- **Program (phases):** V (20)
- **Prerequisite:** III for reads; IV for actions
- **Owning bounded context:** BC-05
- **Required interface:** IF-01, IF-10
- **Data ownership:** Cases, contracts
- **Security responsibility:** Truthful communication
- **Verification responsibility:** State and wording tests
- **Integration dependency:** Helpdesk
- **Acceptance gate:** IG-4

### Human-agent workspace

- **Program (phases):** V (21)
- **Prerequisite:** Case model; approval API
- **Owning bounded context:** BC-05 and experience
- **Required interface:** IF-01
- **Data ownership:** None owned
- **Security responsibility:** Session, permissions
- **Verification responsibility:** Usability, accessibility
- **Integration dependency:** Identity provider
- **Acceptance gate:** IG-4

### External integrations

- **Program (phases):** V (22-25)
- **Prerequisite:** Connector port from Phase 18
- **Owning bounded context:** BC-12, BC-03
- **Required interface:** IF-02, IF-08
- **Data ownership:** Connections
- **Security responsibility:** Egress, signature
- **Verification responsibility:** Certification suite
- **Integration dependency:** Providers
- **Acceptance gate:** IG-4

### Enterprise privacy and governance

- **Program (phases):** VI (26)
- **Prerequisite:** Classification at Phase 7; OD-09
- **Owning bounded context:** BC-15
- **Required interface:** IF-15
- **Data ownership:** Retention, holds, keys
- **Security responsibility:** Erasure, access
- **Verification responsibility:** Privacy walkthrough
- **Integration dependency:** Key service
- **Acceptance gate:** VI exit

### Reliability and disaster recovery

- **Program (phases):** VI (27)
- **Prerequisite:** Instrumentation from Phase 4
- **Owning bounded context:** Platform capability
- **Required interface:** Health and telemetry
- **Data ownership:** None
- **Security responsibility:** Backup protection
- **Verification responsibility:** Drills
- **Integration dependency:** Cloud
- **Acceptance gate:** IG-5

### Tenant commercial controls

- **Program (phases):** VI (28)
- **Prerequisite:** Quota hooks from Phase 5
- **Owning bounded context:** BC-01
- **Required interface:** IF-15
- **Data ownership:** Entitlements, usage
- **Security responsibility:** Entitlement integrity
- **Verification responsibility:** Reconciliation
- **Integration dependency:** Billing system (none chosen)
- **Acceptance gate:** VI exit

### Regional deployment and ecosystem

- **Program (phases):** VII (29)
- **Prerequisite:** Business and regulatory case
- **Owning bounded context:** BC-01, BC-12
- **Required interface:** IF-01, IF-15
- **Data ownership:** Placement
- **Security responsibility:** Residency
- **Verification responsibility:** Regional isolation tests
- **Integration dependency:** Partners
- **Acceptance gate:** VII exit

### Independent assurance

- **Program (phases):** VIII (30)
- **Prerequisite:** Frozen candidate; assessor
- **Owning bounded context:** All
- **Required interface:** All
- **Data ownership:** None
- **Security responsibility:** Independence
- **Verification responsibility:** Repeat critical tests
- **Integration dependency:** Assessor
- **Acceptance gate:** IG-5 and owner decision

### Architecture verification

- **Program (phases):** All
- **Prerequisite:** Fitness functions
- **Owning bounded context:** All
- **Required interface:** All
- **Data ownership:** None
- **Security responsibility:** Evidence of enforcement
- **Verification responsibility:** Per program gate
- **Integration dependency:** None
- **Acceptance gate:** Each gate

## Prerequisites before any implementation

1. Independent review of Phase 1, AMD-001 and Phase 2 (due before Program I exit).
2. ADR-001, ADR-002, ADR-011 and ADR-029 approved, and module rules running in CI (Phase 4).
3. ADR-003 approved before the first tenant table; ADR-009 design before the Phase 7 schema.
4. Threat model (Phase 3) before Program II.
