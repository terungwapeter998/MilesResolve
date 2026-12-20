# Detailed Work-Item Breakdown, Phases 1–30

Every "Required engineering work" item of directive §8, in its own words, with the planned treatment and the evidence that accepts it. Status of every item: **PROPOSED, NOT_IMPLEMENTED**. Item IDs are the phase requirements in the traceability matrix. Section references point to files in `docs/phase-0/` by number.

## Phase 1 — System Constitution and Mission Engineering

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P01-W01 | Define system purpose, operational objectives and measurable outcomes | Purpose and MO-1..MO-5 with measures (02 §2); owner signs the baseline |
| P01-W02 | Define system context and boundaries | Context diagram with inside/outside list (02 §5); reviewed against each connector |
| P01-W03 | Identify actors, stakeholders and operational environments | Actor register and environments local, CI, staging, production (02 §6, §9) |
| P01-W04 | Establish functional and non-functional requirements | SR table with functional and non-functional entries (07); each has source and method |
| P01-W05 | Define system-level quality attributes | Quality attribute scenarios QA-1..QA-8 (02 §8); targets set before Phase 27 |
| P01-W06 | Establish engineering laws and prohibited behaviors | INV-01..08 and prohibitions (02 §4, §3.5); each has a named test |
| P01-W07 | Define system authority and responsibility boundaries | Authority hierarchy and single-authority table (02 §3.1, 03 §5) |
| P01-W08 | Establish requirements traceability | Traceability matrix (13); CI check that each SR has phase, control and test ID |
| P01-W09 | Define mission success and failure conditions | MO success and failure columns (02 §2); pilot baselines recorded before targets |
| P01-W10 | Establish a controlled baseline for future changes | Git tag of the approved commit plus change procedure (11 §2) |

**Required outputs (directive):** a System Constitution, Mission Definition, System Requirements Specification, system context model and requirements traceability matrix.

## Phase 2 — Architecture and Domain Boundary Engineering

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P02-W01 | Identify business domains and bounded contexts | Context map (03 §4); every table and use case belongs to one context |
| P02-W02 | Define logical subsystems and their responsibilities | Twelve-subsystem records (14); each has exclusions |
| P02-W03 | Define ownership of data and business authority | Authority matrix (03 §5); test: no second writer for a critical fact |
| P02-W04 | Establish dependency direction and communication contracts | Dependency rules in an executable check; a forbidden import fails CI |
| P02-W05 | Define API and event boundaries | Interface inventory IF-01..10 (03 §6); OpenAPI and event schemas versioned |
| P02-W06 | Evaluate modular monolith versus service extraction | ADR-001 trade study with extraction triggers (05) |
| P02-W07 | Establish architectural fitness criteria | Fitness functions: import rules, one writer per table, gateway-only credentials |
| P02-W08 | Define architecture decision records | ADR template with all directive fields (05) |
| P02-W09 | Identify prohibited cross-domain dependencies | Prohibited list (03 §4) encoded in the dependency check |
| P02-W10 | Establish architectural change control | Change records in docs/changes/ (11 §2); owner approval required |

**Required outputs (directive):** the System Architecture Description, domain map, component model, dependency map, interface inventory and ADR register.

## Phase 3 — Threat Model, Zero Trust and Privacy Architecture

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P03-W01 | Identify assets, trust boundaries and threat actors | Assets, boundaries B1-B8, actors (08 §1); second reviewer challenges them |
| P03-W02 | Model attack surfaces and abuse cases | Abuse cases T-01..T-18, extended per new connector or tool; each has a test or accepted risk |
| P03-W03 | Assess tenant isolation threats | T-01, T-02 and isolation suite design |
| P03-W04 | Define identity and access-control principles | Deny by default, least privilege, server-derived tenant (08 §3) |
| P03-W05 | Define service-to-service trust | Workload identity per process; no shared database or provider credentials |
| P03-W06 | Model AI prompt injection and retrieval poisoning | T-03, T-04; red-team cases written as specifications for Phase 14 |
| P03-W07 | Assess integration credential exposure | T-10; credential inventory with scope, owner, rotation period |
| P03-W08 | Define secrets and cryptographic key management requirements | Key hierarchy, KMS, rotation and revocation specification; no key in repository |
| P03-W09 | Establish privacy-by-design requirements | Privacy principles (08 §2) turned into schema and logging review checks |
| P03-W10 | Define data classification and protection requirements | Classes and handling rules (08 §2); every column classified at Phase 7 |
| P03-W11 | Establish security verification and threat-review procedures | Review triggers and cadence (08 §1); findings tracked to closure |

**Required outputs (directive):** a threat model, security architecture, privacy architecture, abuse-case register and security requirements traceability.

## Phase 4 — Engineering Platform, Repository and Supply-Chain Governance

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P04-W01 | Define repository conventions and ownership | Layout, naming, CODEOWNERS; every directory has an owner |
| P04-W02 | Establish development environments | One-command local setup on a clean machine |
| P04-W03 | Define build and release architecture | Build once, promote the same artifact; release versioned from a tag |
| P04-W04 | Establish CI/CD security requirements | Pinned actions, least-privilege tokens, no long-lived cloud secrets in CI |
| P04-W05 | Define dependency governance | Admission rule (E-06 §36), lockfiles required, update cadence |
| P04-W06 | Establish software composition analysis | Automated vulnerability and licence scan blocks on agreed severity |
| P04-W07 | Define artifact integrity and provenance | Checksums, SBOM and build provenance attached to each release |
| P04-W08 | Establish code-review requirements | Required review on main; independent reviewer for security-relevant paths |
| P04-W09 | Define branch and release controls | Branch protection verified on GitHub; releases only from protected tags |
| P04-W10 | Establish infrastructure-as-code governance | Infrastructure only from reviewed code; drift detection; plan reviewed before apply |
| P04-W11 | Define engineering documentation standards | ADR, specification and runbook templates; docs change with code |
| P04-W12 | Establish reproducible build and deployment expectations | Locked toolchain and container digests; rebuild gives the same dependency set |

**Required outputs (directive):** engineering platform architecture, repository governance, CI/CD specification, supply-chain security requirements and release-control standards.

## Phase 5 — Multi-Tenant Isolation and Tenant Lifecycle

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P05-W01 | Define tenant identity and lifecycle | Tenant ID and states provisioning, active, suspended, deprovisioning, deleted; transition tests |
| P05-W02 | Establish tenant provisioning and deprovisioning | Idempotent provisioning; deprovisioning export, erasure and evidence retention steps tested |
| P05-W03 | Define tenant configuration and boundaries | Versioned per-tenant configuration with platform floors |
| P05-W04 | Enforce tenant isolation in APIs, databases, workers, events, caches, retrieval, analytics and exports | One two-tenant test per path: API, database, worker, event, cache, retrieval, analytics, export |
| P05-W05 | Evaluate shared-database and alternative isolation models | ADR-003 comparing database, schema and row-level models |
| P05-W06 | Establish tenant-level data ownership | Tenant key on every tenant table; ownership recorded per entity |
| P05-W07 | Define tenant suspension and recovery | Suspension stops new work and outbound actions, keeps evidence; reactivation tested |
| P05-W08 | Establish isolation verification and adversarial testing | Isolation kit mandatory for each module; forged-ID and pooled-connection attacks |
| P05-W09 | Define tenant-level resource and usage controls | Per-tenant rate, queue, model budget and storage limits; noisy-neighbour test |

**Required outputs (directive):** tenant architecture, lifecycle model, isolation policy, tenant data model and tenant-isolation test strategy.

## Phase 6 — Identity, Authentication, Authorization and Privileged Access

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P06-W01 | Define user and service identities | Distinct user and workload identity types; no shared accounts |
| P06-W02 | Establish authentication architecture | ADR-010; OIDC and SAML through a maintained provider or library; MFA for privileged roles |
| P06-W03 | Define authorization models and permission boundaries | Permission catalogue as code; deny when undeclared |
| P06-W04 | Establish role and attribute-based access-control requirements where justified | RBAC first; attributes only for limits, ownership and risk class |
| P06-W05 | Define tenant-scoped identity | A user's session is bound to one tenant; membership checked server-side |
| P06-W06 | Establish privileged-access controls | Separate elevated roles, time-limited, second approver |
| P06-W07 | Define session and token lifecycle | Lifetimes, rotation, revocation bound stated and tested |
| P06-W08 | Establish service identity and workload authentication | Short-lived workload credentials; database role per process |
| P06-W09 | Define authorization auditability | Allow and deny decisions for sensitive actions recorded with actor and policy |
| P06-W10 | Establish access revocation and emergency access procedures | Revoke on offboarding; break-glass with expiry, alert and later review |

**Required outputs (directive):** identity architecture, authorization model, permission matrix, privileged-access policy and access-control verification plan.

## Phase 7 — Canonical Data Model, Domain Integrity and Transactions

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P07-W01 | Define canonical domain entities | Entity catalogue (15 §2) refined into a data model |
| P07-W02 | Establish entity ownership | One owning context per entity; cross-context access by interface |
| P07-W03 | Define relationships and lifecycle states | State diagrams and allowed transitions per lifecycle entity |
| P07-W04 | Establish database integrity constraints | Keys, foreign keys, unique and check constraints tested by direct SQL |
| P07-W05 | Define transaction boundaries | Transaction map: state, evidence and outbox commit together |
| P07-W06 | Establish concurrency-control requirements | Optimistic version per aggregate; locked evaluation for cumulative limits |
| P07-W07 | Define monetary and temporal representation | Integer minor units plus currency; UTC instants plus tenant time zone |
| P07-W08 | Establish data validation and migration governance | Input schemas; reviewed forward migrations, expand then contract |
| P07-W09 | Define data correction and lineage mechanisms | Linked correction records; source and time on imported facts |
| P07-W10 | Establish database performance and integrity verification | Query plans for critical paths on seeded volume; scheduled integrity checks |

**Required outputs (directive):** canonical data model, database architecture, entity lifecycle specifications, transaction-boundary map and data-integrity requirements.

## Phase 8 — Event Messaging and Interaction Ingestion

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P08-W01 | Define interaction ingestion contracts | Per-source contract: authentication, size, fields, normalization |
| P08-W02 | Establish event schemas and versioning | Versioned envelope (IF-03); compatibility test per change |
| P08-W03 | Define idempotency and deduplication | Unique constraint on tenant, source and provider message ID |
| P08-W04 | Establish event persistence and delivery requirements | Persist before acknowledging; at-least-once delivery |
| P08-W05 | Evaluate transactional outbox and inbox patterns | ADR-004 with inbox deduplication for consumers |
| P08-W06 | Define retry, timeout and dead-letter handling | Bounded retries with backoff, timeouts, dead-letter with redrive tool |
| P08-W07 | Establish ordering requirements where necessary | Ordering per aggregate only, by version; documented where required |
| P08-W08 | Define event replay and recovery | Replay from stored input without repeating external effects |
| P08-W09 | Establish tenant-aware event processing | Tenant in envelope; consumer sets tenant context before work |
| P08-W10 | Define event provenance and correlation | Correlation and causation IDs; source and receipt time kept |

**Required outputs (directive):** event architecture, interaction-ingestion specification, event catalog, schema governance and messaging verification plan.

## Phase 9 — Customer Identity Resolution and Customer Truth Layer

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P09-W01 | Define customer identity and identifier models | Customer, account and identifier types with verification level |
| P09-W02 | Establish identity-resolution rules | Deterministic match rules on verified identifiers only |
| P09-W03 | Define confidence and ambiguity handling | Outcomes matched, ambiguous, unknown; ambiguous goes to a person |
| P09-W04 | Prevent unsupported identity merges | No merge without rule or human decision; false-merge set in CI |
| P09-W05 | Establish customer interaction history | Timeline of interactions with source |
| P09-W06 | Define source-of-truth precedence | Precedence table per fact; system of record wins for its own facts |
| P09-W07 | Establish customer context freshness | Freshness limit per fact; stale facts re-read before consequential use |
| P09-W08 | Define data provenance and correction | Provenance per field; correction record, not overwrite |
| P09-W09 | Establish identity conflict resolution | Conflict queue; reversible merge and split |
| P09-W10 | Define tenant-scoped customer access | Context queries pass tenant and permission filters; isolation tests |

**Required outputs (directive):** customer identity architecture, Customer Truth Layer model, identity-resolution policy and identity-quality verification plan.

## Phase 10 — Universal Conversation Understanding and Multilingual Processing

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P10-W01 | Define interaction normalization | Canonical message form; raw input retained |
| P10-W02 | Establish conversation and message models | Conversation and message schema with channel and direction |
| P10-W03 | Define language identification | Language ID with confidence; unsupported routes to a person |
| P10-W04 | Establish intent and entity extraction | Schema-bound extraction evaluated per intent and entity |
| P10-W05 | Define sentiment and urgency signals | Labelled signals used for priority, never for authorization |
| P10-W06 | Establish conversation summarization | Summaries link to source messages; marked as generated |
| P10-W07 | Define ambiguity and uncertainty handling | Explicit uncertain and multiple-intent outputs; thresholds approved in advance |
| P10-W08 | Establish multilingual evaluation | Per-language datasets and thresholds |
| P10-W09 | Define structured output contracts | Versioned output schemas; invalid output rejected |
| P10-W10 | Establish provenance for extracted information | Model, prompt version and source span stored with each extraction |

**Required outputs (directive):** conversation-understanding architecture, processing contracts, language-support policy and evaluation specifications.

## Phase 11 — Knowledge Intelligence and Retrieval Lifecycle

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P11-W01 | Define knowledge-source registration | Source registry with owner, access rule, jurisdiction and refresh |
| P11-W02 | Establish ingestion and normalization | Parsing and normalization with rejection reporting |
| P11-W03 | Define indexing and retrieval | ACL-filtered retrieval measured with filtered-recall tests |
| P11-W04 | Establish source attribution | Every passage cites document and version |
| P11-W05 | Define versioning and freshness | Draft, review, approved, published, expired, withdrawn states; stale alerts |
| P11-W06 | Establish document-level and tenant-level access controls | Filter before ranking; cross-tenant and cross-role tests |
| P11-W07 | Assess retrieval poisoning and malicious content | Poisoned-document cases; publication approval |
| P11-W08 | Establish deletion and re-indexing procedures | Deletion reaches chunks and embeddings; verified by query; rebuild procedure |
| P11-W09 | Define retrieval evaluation | Recall and precision set with thresholds |
| P11-W10 | Establish evidence-grounded response requirements | Answer cites sources or declines; groundedness evaluated |

**Required outputs (directive):** knowledge architecture, ingestion contracts, retrieval policy, knowledge lifecycle specification and retrieval evaluation plan.

## Phase 12 — AI Model Gateway and Provider Governance

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P12-W01 | Define model-provider abstraction | Provider port; no provider SDK outside the module |
| P12-W02 | Establish model and capability registry | Registry of allowed model versions, capabilities and data terms |
| P12-W03 | Define structured model invocation | Typed request with schema-constrained result |
| P12-W04 | Establish input and output validation | Size limits, redaction on input; schema validation on output |
| P12-W05 | Define model selection and fallback criteria | Routing rules; fallback only to an approved, evaluated model |
| P12-W06 | Establish cost and usage controls | Per-tenant and per-case token and cost budgets with hard stop |
| P12-W07 | Define timeout and failure handling | Deadlines, bounded retry, typed failure leading to human handling |
| P12-W08 | Establish model version tracking | Exact model and prompt version recorded per call |
| P12-W09 | Define sensitive-data handling | Data class permitted per provider; redaction tests |
| P12-W10 | Establish model access and audit controls | Only named workloads may call; calls audited without raw personal data in logs |

**Required outputs (directive):** AI gateway architecture, provider contracts, model governance policy and AI operational risk register.

## Phase 13 — Agent Orchestration, Tool Contracts and Containment

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P13-W01 | Define agent responsibilities | Role card per agent: task, inputs, tools, forbidden acts |
| P13-W02 | Establish bounded task execution | Step, time, token and cost limits enforced outside the model |
| P13-W03 | Define tool contracts and schemas | Tool registry with JSON schemas and version |
| P13-W04 | Establish tool authorization boundaries | Tool call authorized as acting user within tenant; read-only at first |
| P13-W05 | Prevent unrestricted credential access | Agents hold no secrets; tools resolve credentials server-side |
| P13-W06 | Define tool-call validation | Arguments validated and object ownership checked before execution |
| P13-W07 | Establish context isolation | Context built per case and tenant; no shared memory across tenants |
| P13-W08 | Define prompt-injection containment | Injection cases in CI; no authority reachable from the model |
| P13-W09 | Establish execution budgets and limits | Loop and budget termination tests |
| P13-W10 | Define escalation and human handoff | Handoff with reason and context to a queue |
| P13-W11 | Prevent agents from directly bypassing policy and execution authorities | No dependency path or database grant from agents to policy writes or gateway |

**Required outputs (directive):** agent architecture, tool registry specification, orchestration contracts and agent-containment verification plan.

## Phase 14 — AI Evaluation, Red Team and Continuous Quality

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P14-W01 | Define representative evaluation datasets | Versioned datasets with provenance, consent and coverage notes |
| P14-W02 | Establish quality and safety metrics | Metrics with definitions and thresholds approved before runs |
| P14-W03 | Define hallucination and grounding evaluation | Claim-level support check against cited passages with human sample |
| P14-W04 | Establish adversarial test cases | Red-team suite kept and extended from incidents |
| P14-W05 | Evaluate prompt injection | Direct and indirect injection cases |
| P14-W06 | Test retrieval reliability | Retrieval regression across versions |
| P14-W07 | Establish multilingual evaluation | Per-language results reported separately |
| P14-W08 | Define regression testing | Evaluation runs in CI on relevant changes |
| P14-W09 | Establish model-change evaluation | Candidate versus current comparison and shadow run before promotion |
| P14-W10 | Define production monitoring and rollback criteria | Online signals, alert thresholds and one-step rollback |

**Required outputs (directive):** AI evaluation framework, red-team scenarios, benchmark specifications, model release gates and continuous evaluation strategy.

## Phase 15 — Deterministic Policy and Decision Intelligence

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P15-W01 | Define policy representation | ADR-007; typed, versioned rules as data |
| P15-W02 | Establish policy evaluation | Pure function of facts, parameters, time and policy version |
| P15-W03 | Define rule precedence and conflict resolution | Explicit priority; any unresolved conflict denies |
| P15-W04 | Establish policy versioning | Immutable published versions with effective dates |
| P15-W05 | Define decision explainability | Decision lists the rules that fired |
| P15-W06 | Establish decision evidence | Inputs, version and result written to evidence |
| P15-W07 | Define eligibility and business-rule evaluation | Refund and return eligibility rules with limits |
| P15-W08 | Establish policy testing | Table and property tests; publish blocked on failure |
| P15-W09 | Define fail-closed behavior | Missing or stale fact gives deny or human approval |
| P15-W10 | Separate recommendations from authoritative decisions | Different types for recommendation and decision; no conversion without evaluation |

**Required outputs (directive):** policy architecture, decision model, policy registry specification and deterministic decision verification plan.

## Phase 16 — Authorization, Risk and Human Approval

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P16-W01 | Define risk classification | Risk classes by amount, reversibility, data and customer impact |
| P16-W02 | Establish action-specific authorization | Permission per action type and resource |
| P16-W03 | Define approval requirements | Matrix from risk class to approver role and count |
| P16-W04 | Establish approval identity and attribution | Approver identity, time and displayed parameters recorded |
| P16-W05 | Define approval expiry and revocation | Expiry per class; revocation before dispatch tested |
| P16-W06 | Establish separation of duties where necessary | Requester cannot approve own high-risk action |
| P16-W07 | Define high-risk action controls | Lower limits, second approver, cumulative caps |
| P16-W08 | Establish emergency-stop mechanisms | Stop at tenant, connector, workflow, action; checked at dispatch |
| P16-W09 | Define authorization evidence | Authorization record with policy version and parameter hash (15 §2) |
| P16-W10 | Establish authorization re-evaluation when material conditions change | Re-evaluate at dispatch; changed order or policy voids approval |

**Required outputs (directive):** authorization architecture, risk model, approval workflow specification and authorization test strategy.

## Phase 17 — Durable Workflow Orchestration and Distributed State

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P17-W01 | Define workflow lifecycle | Instance states created, running, waiting, completed, failed, needs_human, cancelled |
| P17-W02 | Establish durable state transitions | Transitions persisted atomically with history |
| P17-W03 | Evaluate orchestration technologies | ADR-005 spike with fault injection |
| P17-W04 | Define retry and timeout policies | Per-step retry class and deadline; no blind retry of effects |
| P17-W05 | Establish idempotent workflow operations | Stable step keys; replay does not repeat effects |
| P17-W06 | Define compensation and recovery | Compensation as new authorized action; recovery table per step |
| P17-W07 | Establish cancellation and interruption | Cancel rules before and after dispatch |
| P17-W08 | Define concurrency control | One active action per resource; version checks |
| P17-W09 | Establish workflow versioning | Definitions versioned; running instances finish on their version or migrate by test |
| P17-W10 | Define stuck-execution detection | Maximum age per state with alert |
| P17-W11 | Establish recovery and reconciliation requirements | Reconcile with external state before resuming after outage or restore |

**Required outputs (directive):** workflow architecture, workflow state model, orchestration technology decision and failure-recovery verification plan.

## Phase 18 — Action Execution Gateway and External Outcome Verification

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P18-W01 | Define executable action contracts | Action catalogue: parameters, preconditions, limits, verification, idempotency support |
| P18-W02 | Establish authorization checks before execution | Gateway verifies authorization, hash, expiry and stop switches |
| P18-W03 | Define idempotency keys and request identity | Key owned by the business intent, stored before dispatch, reused on retry; one open intent per order and action type |
| P18-W04 | Establish external integration isolation | Egress allow-list, per-tenant credential, circuit breaker |
| P18-W05 | Define timeout and uncertain-outcome handling | Timeout sets unknown and starts reconciliation |
| P18-W06 | Establish external acknowledgement handling | Acknowledged state separate from verified |
| P18-W07 | Define independent outcome verification | Separate read-back or signed event with deadline |
| P18-W08 | Establish reconciliation procedures | Reconciler with bounded attempts then human queue |
| P18-W09 | Prevent duplicate consequential operations | Unique constraint and re-read of remote state before dispatch |
| P18-W10 | Define customer-facing outcome reporting rules | Message templates per state; no success wording before verification |

**Required outputs (directive):** execution gateway architecture, action catalog, execution contracts and outcome-verification strategy.

## Phase 19 — Execution Ledger, Evidence, Audit and Reconciliation

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P19-W01 | Define execution records | Record types for decision, approval, attempt, verification, correction |
| P19-W02 | Establish append-only evidence requirements | Insert-only grants; update and delete fail in test |
| P19-W03 | Define decision and policy references | Every attempt references decision and policy version |
| P19-W04 | Establish actor and authorization attribution | Actor, delegation and authorization recorded |
| P19-W05 | Record execution state transitions | Every transition appends a record |
| P19-W06 | Define external evidence references | External ID, response digest, read time; personal data by reference |
| P19-W07 | Establish correction and amendment mechanisms | Correction links to original with reason and approver |
| P19-W08 | Define reconciliation records | Reconciliation result records both sides and outcome |
| P19-W09 | Establish audit access controls | Read permission separate from write; audit reads logged |
| P19-W10 | Define evidence retention and integrity verification | Hash chain, signed checkpoints, independent verifier; retention from Phase 26 |

**Required outputs (directive):** execution ledger architecture, evidence model, audit specification and reconciliation framework.

## Phase 20 — MilesResolve Support, Ticket Lifecycle, Triage and Resolution

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P20-W01 | Define ticket and case lifecycle | Case states new, triaged, in_progress, waiting, resolved, closed, reopened |
| P20-W02 | Establish customer interaction association | Interactions linked to cases; relink is audited |
| P20-W03 | Define routing and assignment | Rules-based routing with fallback queue |
| P20-W04 | Establish triage and priority | Priority from declared rules; model signal is advisory |
| P20-W05 | Define service-level management | Timers with business hours and breach alerts |
| P20-W06 | Establish resolution workflows | Workflow bound to a resolution contract |
| P20-W07 | Define escalation and reopening | Escalation paths; reopen keeps prior evidence |
| P20-W08 | Establish customer communication history | Complete message history with delivery state |
| P20-W09 | Integrate approved intelligence and execution capabilities | Only published interfaces to intelligence and Program IV |
| P20-W10 | Define resolution evidence requirements | Contract lists required evidence per resolution type |

**Required outputs (directive):** support-domain architecture, ticket lifecycle specification, resolution workflow model and support acceptance tests.

## Phase 21 — Human-Agent Workspace, Copilot and Operations Command Center

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P21-W01 | Define agent workspace | Workspace shell with role-based views |
| P21-W02 | Establish customer context presentation | Verified facts, source and age shown separately from AI text |
| P21-W03 | Define conversation and case views | Conversation timeline with case state |
| P21-W04 | Establish AI recommendation presentation | Proposal labelled AI, with sources and uncertainty |
| P21-W05 | Define human approval interfaces | Exact parameters, policy reason and risk shown before approve or reject |
| P21-W06 | Establish action confirmation and status visibility | Distinct pending, unknown, verified, failed displays |
| P21-W07 | Define operational queues | Queues by state, SLA and risk, including exceptions |
| P21-W08 | Establish supervisor controls | Stop switches, reassignment and limits |
| P21-W09 | Define audit and investigation views | Case evidence chain viewer for authorized roles |
| P21-W10 | Establish accessible and responsive interaction design | WCAG 2.2 AA checks, keyboard use, responsive layouts |

**Required outputs (directive):** UX architecture, interface specifications, human-approval interaction model and usability verification plan.

## Phase 22 — Enterprise Integration Fabric and Connectors

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P22-W01 | Define connector architecture | Port with read, execute, verify, reconcile |
| P22-W02 | Establish provider authentication | Per-provider auth flow; token refresh and revocation |
| P22-W03 | Define credential isolation | Secret manager; references only in database |
| P22-W04 | Establish webhook verification | Signature, timestamp and replay checks |
| P22-W05 | Define API rate-limit handling | Per-provider limit budgets and backoff |
| P22-W06 | Establish retries and recovery | Retry only for safe or idempotent operations |
| P22-W07 | Define connector health monitoring | Health probes, error and latency metrics, tenant-visible status |
| P22-W08 | Establish schema normalization | Map to canonical types; unknown fields preserved, not trusted |
| P22-W09 | Define connector versioning | Connector and provider API versions pinned with upgrade tests |
| P22-W10 | Establish tenant-specific configuration | Per-tenant scopes and settings, validated |
| P22-W11 | Define external-system failure containment | Bulkheads and circuit breakers; outage test |

**Required outputs (directive):** integration architecture, connector contracts, credential governance and integration verification suite.

## Phase 23 — No-Code Workflow, Policy and Tenant Configuration

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P23-W01 | Define tenant configuration boundaries | Schema of what a tenant may change and platform floors it may not |
| P23-W02 | Establish workflow configuration models | Versioned declarative workflow templates, no arbitrary code |
| P23-W03 | Define configuration validation | Schema and semantic validation before publish |
| P23-W04 | Establish policy configuration governance | Draft, review, approve, publish for policies |
| P23-W05 | Define versioning and rollback | Immutable versions with one-step rollback |
| P23-W06 | Establish change approval | Second-person approval for risk-raising changes |
| P23-W07 | Define configuration permissions | Separate author and publisher permissions |
| P23-W08 | Prevent configuration from bypassing platform invariants | Negative tests: cannot disable tenancy, approval floor, evidence or verification |
| P23-W09 | Establish configuration testing and simulation | Simulation on historical cases without effects |
| P23-W10 | Define auditability of tenant changes | Who, what, before, after and why recorded |

**Required outputs (directive):** configuration architecture, workflow configuration specification, policy administration model and configuration assurance plan.

## Phase 24 — Omnichannel Continuity and Customer Experience Orchestration

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P24-W01 | Define channel abstraction | Channel port for receive, send, delivery status |
| P24-W02 | Establish interaction correlation | Correlation by verified identifiers and thread references |
| P24-W03 | Define conversation continuity | One case across channels without merging identities |
| P24-W04 | Establish channel-specific delivery behavior | Per-channel length, format, retry and window rules |
| P24-W05 | Define identity continuity | Verification level carried per channel; no silent upgrade |
| P24-W06 | Establish escalation between channels | Escalation preserves history and states the new channel |
| P24-W07 | Define channel failure handling | Failed delivery visible; idempotent resend |
| P24-W08 | Establish customer communication preferences | Preference record honoured before sending |
| P24-W09 | Define consent and privacy requirements | Consent basis stored; withdrawal tested |
| P24-W10 | Establish channel-level observability | Delivery, latency and failure metrics per channel |

**Required outputs (directive):** omnichannel architecture, channel contracts, conversation continuity model and channel verification strategy.

## Phase 25 — Outcome Intelligence, Analytics and Attribution

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P25-W01 | Define outcome metrics | Metric registry with numerator, denominator, window, owner |
| P25-W02 | Establish event and evidence lineage | Each metric traces to events or evidence IDs |
| P25-W03 | Define operational data models | Projections rebuildable from events |
| P25-W04 | Establish tenant-scoped analytics | Tenant filter on every query and export |
| P25-W05 | Define resolution effectiveness | Verified resolution with reopen window |
| P25-W06 | Establish automation-quality measurement | False automation, override and harmful-action rates |
| P25-W07 | Define customer experience indicators | Satisfaction and repeat contact with sample size |
| P25-W08 | Establish attribution methodology | Comparison method declared: baseline, control or none |
| P25-W09 | Define reporting consistency | One definition per metric used everywhere |
| P25-W10 | Prevent unsupported claims about AI impact or business outcomes | Report wording rule: no impact claim without comparison |

**Required outputs (directive):** analytics architecture, metric definitions, data lineage model and outcome-validation framework.

## Phase 26 — Governance, Privacy, Retention and Compliance Evidence

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P26-W01 | Define data classification | Field-level classification inventory |
| P26-W02 | Establish data retention policies | Retention period per class and jurisdiction |
| P26-W03 | Define deletion and legal-hold procedures | Erasure and hold procedures tested across stores and backups |
| P26-W04 | Establish privacy request handling | Request intake, identity check, export, erase, deadline tracking |
| P26-W05 | Define data access governance | Access review and least-privilege recertification |
| P26-W06 | Establish audit and compliance evidence collection | Evidence collected from CI, logs and reviews with timestamps |
| P26-W07 | Define policy ownership | Named owner and review date per policy |
| P26-W08 | Establish governance review processes | Scheduled review with recorded outcomes |
| P26-W09 | Map applicable regulatory obligations based on actual operating jurisdictions | Obligation register from confirmed jurisdictions (OD-09) with counsel |
| P26-W10 | Distinguish implemented controls from claimed compliance | Control status labels per E-06 §32; no compliance claim from design |

**Required outputs (directive):** governance architecture, privacy-control matrix, retention specification and compliance-evidence framework.

## Phase 27 — Observability, SRE, Resilience and Disaster Recovery

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P27-W01 | Define service-level indicators and objectives | SLIs for intake, decision, dispatch, verification; SLOs from baselines |
| P27-W02 | Establish distributed tracing | OpenTelemetry trace across API, worker, connector |
| P27-W03 | Define structured logging and metrics | Log schema, redaction test, metric catalogue |
| P27-W04 | Establish alerting and incident response | Alert to owner and runbook; incident severity and review process |
| P27-W05 | Define capacity and performance testing | Load profiles from expected volume; capacity headroom |
| P27-W06 | Establish backup and restoration | Point-in-time recovery; restores rehearsed |
| P27-W07 | Define disaster recovery | Scenarios for database, region, provider and credential loss |
| P27-W08 | Establish recovery objectives | RPO and RTO approved by owner |
| P27-W09 | Define dependency failure handling | Failure behaviour per dependency (16) |
| P27-W10 | Establish chaos and resilience testing | Fault injection in staging on a schedule |
| P27-W11 | Define operational readiness gates | Checklist with evidence required before launch or pilot |

**Required outputs (directive):** SRE architecture, observability specification, reliability objectives, incident procedures and disaster-recovery verification.

## Phase 28 — Tenant Administration, Entitlements, Usage Metering and Commercial Controls

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P28-W01 | Define tenant administration | Tenant admin console with audited actions |
| P28-W02 | Establish subscription and entitlement models | Plan and entitlement model, versioned |
| P28-W03 | Define feature-access enforcement | Server-side check at each gated feature |
| P28-W04 | Establish usage measurement | Usage events with idempotency keys |
| P28-W05 | Define metering accuracy | Reconciliation tolerance stated; discrepancies queued |
| P28-W06 | Establish quotas and limits | Soft and hard limits with notice |
| P28-W07 | Define commercial configuration | Commercial settings versioned and approved |
| P28-W08 | Establish tenant-level billing evidence | Invoice lines trace to usage events |
| P28-W09 | Define plan transitions and suspension | Upgrade, downgrade, suspension rules; in-flight actions reconciled |
| P28-W10 | Establish administrative auditability | All administrative changes recorded |

**Required outputs (directive):** entitlement architecture, usage-metering model, tenant administration specification and commercial-control verification plan.

## Phase 29 — Regional Deployment, Data Residency and Developer Ecosystem

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P29-W01 | Define regional deployment architecture | Regional cell design from one codebase |
| P29-W02 | Establish data residency requirements | Residency requirement per jurisdiction with counsel |
| P29-W03 | Evaluate regional data-processing boundaries | Map of where data, backups, logs and model processing go |
| P29-W04 | Define cross-region communication | Only approved control data crosses regions, listed |
| P29-W05 | Establish regional failure isolation | Region failure drill |
| P29-W06 | Define localization requirements | Locale, time zone, currency and language requirements |
| P29-W07 | Establish regional operational ownership | Named owner and on-call per region |
| P29-W08 | Define developer API governance | Scopes, quotas, keys, terms and review for developer access |
| P29-W09 | Establish API versioning and compatibility | Versioning and deprecation policy with contract tests |
| P29-W10 | Define partner integration requirements | Partner onboarding and certification criteria |
| P29-W11 | Establish ecosystem security controls | Sandbox isolation, app review, revocation |
| P29-W12 | Evaluate regional cost and operational implications | Written cost and operations case before approval |

**Required outputs (directive):** global deployment architecture, data-residency model, regional operations specification and developer ecosystem governance.

## Phase 30 — Independent Verification, Security Assessment and Production Launch Certification

| ID | Required work | Treatment and acceptance evidence |
|----|---------------|-----------------------------------|
| P30-W01 | Verify requirements traceability | Assessor reproduces the traceability matrix from evidence |
| P30-W02 | Conduct independent architecture review | Independent review against architecture and ADRs |
| P30-W03 | Conduct adversarial security assessment | Independent penetration and abuse testing |
| P30-W04 | Verify tenant isolation | Two-tenant adversarial testing on all paths |
| P30-W05 | Verify authorization and policy enforcement | Bypass, escalation and tamper testing |
| P30-W06 | Verify AI containment | Injection and tool-misuse red team |
| P30-W07 | Verify execution and outcome integrity | Duplicate, lost response and no-effect tests against simulator and sandbox |
| P30-W08 | Verify evidence and audit integrity | Independent chain verification and tamper attempts |
| P30-W09 | Conduct performance and load testing | Approved load profile met |
| P30-W10 | Conduct failure-injection and recovery testing | Fault injection with recovery within objectives |
| P30-W11 | Verify backup and disaster recovery | Timed restore and disaster exercise |
| P30-W12 | Verify operational readiness | Runbooks, on-call, alerts exercised |
| P30-W13 | Verify deployment and rollback procedures | Deploy and rollback rehearsal including migrations |
| P30-W14 | Review unresolved risks and exceptions | Each open risk accepted with expiry or fixed |
| P30-W15 | Establish a documented production launch decision | Signed owner decision with conditions |

**Required outputs (directive):** independent verification report, security assessment report, test evidence package, risk disposition register, operational readiness assessment and production certification recommendation.
