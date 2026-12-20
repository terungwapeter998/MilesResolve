# System Architecture Description, Context, Components, Diagrams and Dependencies

| Field | Value |
|---|---|
| Document ID | P2-D08, D09, D10, D13, D16 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | ADR-001, ADR-019 |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverables 8, 9, 10, 13 and 16. **PROPOSED; nothing is implemented.** This revises `docs/phase-0/03-architecture.md`; where they differ, this proposal is the newer one and neither is implemented.

## 1. Description (8)

A **modular monolith**: one codebase and one release, run as an API process and a worker process with different database roles and credentials, over one PostgreSQL database. Sixteen modules (a shared kernel and fifteen contexts) with enforced, acyclic dependencies. See `18-trade-study.md` for why, and `17-adrs.md` for status.

The mandatory chain is structural: intelligence modules cannot import execution or workflow; `decision` cannot import intelligence; only `execution` uses write credentials, only in the worker; only the verifier sets `verified`; evidence is appended in the same transaction as the state it records.

## 2. Context model (9)

```mermaid
flowchart LR
  Cust[End customer] --> MR((MilesResolve))
  Staff[Agents, supervisors, tenant admins] --> MR
  Ops[Platform operators, auditors] --> MR
  MR <--> Com[Commerce and payment]
  MR <--> Help[Helpdesk and email]
  MR --> Carrier[Fulfillment]
  MR <--> AI[Model providers]
  MR <--> IdP[Identity provider]
  MR --> Obs[Telemetry and cloud]
```

## 3. Component model (10)

| Module | Responsibility | Context | Runs in |
|---|---|---|---|
| kernel | Shared identifiers, money, time, event envelope | shared | none |
| tenancy | Tenants, plans, usage | BC-01 | API, worker |
| access | Membership, roles, grants | BC-02 | API, worker |
| interaction | Intake, messages, send | BC-03 | API, worker |
| customer | Identity, context, signals | BC-04 | API, worker |
| case | Cases, contracts, queues, outcome wording | BC-05 | API, worker |
| knowledge | Sources, documents, retrieval | BC-06 | API, worker |
| ai-runtime | Model gateway and registry | BC-07 | API, worker |
| resolution | Understanding, recommendation, agents | BC-08 | worker |
| decision | Policy, approval, authorization, limits, stops | BC-09 | API, worker |
| workflow | Durable process | BC-10 | worker |
| execution | Intents, attempts, gateway, verifier, reconciler | BC-11 | worker |
| integration | Adapters, connections, observations | BC-12 | API, worker |
| evidence | Ledger | BC-13 | API, worker |
| insight | Projections and reports | BC-14 | API, worker |
| governance | Config, retention, holds, privacy | BC-15 | API, worker |

Inside each module: `api` (published interface), `domain` (rules, no framework or I/O), `application` (use cases), `adapters` (persistence, providers). Other modules import `api` only.

## 4. Diagrams (13)

### Containers

```mermaid
flowchart TB
  Web[Web client] -->|HTTPS| API[API process]
  Ext[Providers] -->|signed webhooks| API
  API --> DB[(PostgreSQL)]
  Worker[Worker process] --> DB
  Disp[Outbox dispatcher role] --> DB
  Worker -->|write credentials| Ext
  API -->|read credentials| Ext
  API --> Model[Model providers]
  Worker --> Model
  API --> Obj[(Object storage)]
  API --> Sec[Secret and key service]
  Worker --> Sec
```

### Consequential operation

```mermaid
sequenceDiagram
  participant R as Resolution Intelligence
  participant D as Decision Authority
  participant W as Workflow
  participant X as Execution
  participant P as Provider
  participant E as Evidence
  R->>D: proposal (untrusted)
  D->>P: re-read facts (via integration)
  D->>E: decision
  D-->>D: human approval if required
  D->>E: authorization and limit reservation
  W->>X: dispatch authorized action
  X->>E: attempt recorded as dispatching
  X->>P: execute with intent key
  P-->>X: acknowledgement or nothing
  X->>P: read back
  X->>E: verified, failed_no_effect or unknown
```

## 5. Dependency graph (16)

Allowed direct dependencies. Generated from the same data that is checked here for cycles and the hard rules; Program I Phase 4 must turn it into the CI rule. Edges to `kernel`, `tenancy` and `access` are omitted from the diagram.

| Module | May depend on |
|---|---|
| kernel | nothing |
| tenancy | kernel |
| access | kernel, tenancy |
| governance | kernel, tenancy, access, evidence |
| evidence | kernel, tenancy |
| integration | kernel, tenancy, access, evidence |
| interaction | kernel, tenancy, access, integration, evidence |
| ai-runtime | kernel, tenancy, access |
| knowledge | kernel, tenancy, access, ai-runtime, integration |
| customer | kernel, tenancy, access, integration, interaction, evidence |
| decision | kernel, tenancy, access, governance, evidence, customer, integration |
| resolution | kernel, tenancy, access, ai-runtime, knowledge, customer, interaction, decision |
| execution | kernel, tenancy, access, decision, integration, evidence |
| workflow | kernel, tenancy, access, decision, execution, evidence |
| case | kernel, tenancy, access, interaction, customer, workflow, decision, evidence |
| insight | kernel, tenancy, access, evidence |

```mermaid
flowchart TD
  governance --> evidence
  integration --> evidence
  interaction --> integration
  interaction --> evidence
  knowledge --> ai_runtime
  knowledge --> integration
  customer --> integration
  customer --> interaction
  customer --> evidence
  decision --> governance
  decision --> evidence
  decision --> customer
  decision --> integration
  resolution --> ai_runtime
  resolution --> knowledge
  resolution --> customer
  resolution --> interaction
  resolution --> decision
  execution --> decision
  execution --> integration
  execution --> evidence
  workflow --> decision
  workflow --> execution
  workflow --> evidence
  case --> interaction
  case --> customer
  case --> workflow
  case --> decision
  case --> evidence
  insight --> evidence
```

`resolution` depends on `decision` only for the proposal contract that `decision` owns. `interaction` is told to send through an event from `case` (case.reply_requested), so it does not depend on `case`. `case` learns action outcomes from events.

`customer` must not depend on `ai-runtime`: `decision` depends on `customer`, so it would reach model code transitively. Customer signals (S3) are therefore computed in `resolution` and stored through the `customer` interface as labelled, advisory values that `decision` may not read as facts.
