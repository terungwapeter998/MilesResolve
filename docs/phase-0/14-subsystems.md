# Twelve-Subsystem Specifications

> **Phase 2 note (2026-12-20, Phase 2 approved):** corrected where noted; the fuller approved revision is in `docs/phase-2/06-subsystems.md`.

Deliverable 19 and directive §10. Every subsystem has all thirteen required attributes. Status: **PROPOSED, NOT_IMPLEMENTED**. All calls carry tenant context; all telemetry carries tenant and correlation IDs. Contract IDs are in `03` §6; platform identity (Phase 6) is a shared module.

Case management is a thirteenth logical module (`case`, context BC-05): see `docs/phase-2/06-subsystems.md`.

## S1 Universal Interaction Gateway

| Attribute | Specification |
|---|---|
| Mission | Accept customer interactions reliably |
| Scope | Receive, authenticate, deduplicate, persist, normalize |
| Explicit exclusions | Intent analysis, reply generation, business decisions |
| Data ownership | Raw interaction, channel metadata |
| Authority ownership | Accept or reject inbound input |
| Inputs and outputs | In: webhook, email, API. Out: normalized interaction |
| API and event contracts | IF-02; event interaction.received v1 |
| Dependencies | S12 (tenant), identity |
| Security boundaries | External senders untrusted; signature, replay, size and rate checks |
| Failure modes | Duplicate, forged, oversized or poison message; provider stops sending |
| Recovery behavior | Dedup by provider message ID; dead-letter and redrive; poll provider to fill gaps |
| Observability | Ingest lag, rejects, dead-letter depth |
| Verification | Contract, forgery, replay, duplicate tests |

## S2 Customer Identity and Context

| Attribute | Specification |
|---|---|
| Mission | Know who the customer is, or say it is unknown |
| Scope | Identity resolution, account mapping, context assembly |
| Explicit exclusions | End-user login; signals and predictions; decisions |
| Data ownership | Customer, identifier links, context snapshots |
| Authority ownership | Identity links (merge, split) |
| Inputs and outputs | In: interaction, connector reads. Out: matched, ambiguous or unknown plus context |
| API and event contracts | context query API; event customer.resolved |
| Dependencies | S1, S9, S12 |
| Security boundaries | Field-level minimization; tenant and permission filters |
| Failure modes | False match, stale or conflicting source, source outage |
| Recovery behavior | Keep ambiguity; label stale; reversible merge; re-read on recovery |
| Observability | Ambiguity rate, freshness, merge reversals |
| Verification | False-merge set, isolation tests |

## S3 Customer Intelligence (Truth Layer)

| Attribute | Specification |
|---|---|
| Mission | Derive labelled signals from history |
| Scope | History, sentiment, urgency, repeat contact, later prediction |
| Explicit exclusions | Facts of record; authorization; identity merges |
| Data ownership | Derived signals with provenance and confidence |
| Authority ownership | None |
| Inputs and outputs | In: events. Out: signals |
| API and event contracts | signal query API; event signal.updated |
| Dependencies | S2 for storage; computed outside the customer module so policy never depends on model code |
| Security boundaries | Purpose limitation; tenant scope |
| Failure modes | Missing, stale or biased signal |
| Recovery behavior | Continue without signals; rebuild from events |
| Observability | Signal age, coverage, drift |
| Verification | Provenance present; predictions labelled |

## S4 Knowledge Intelligence

| Attribute | Specification |
|---|---|
| Mission | Give current, authorized, attributable knowledge |
| Scope | Source registry, ingestion, versioning, indexing, retrieval |
| Explicit exclusions | Granting permission; executing instructions found in documents |
| Data ownership | Documents, versions, chunks, embeddings |
| Authority ownership | Publication state |
| Inputs and outputs | In: sources. Out: cited passages or none |
| API and event contracts | retrieval API; event knowledge.published or withdrawn |
| Dependencies | S5, S12 |
| Security boundaries | Content untrusted; ACL applied in the query before ranking |
| Failure modes | Poisoned, stale or missing content; low filtered recall |
| Recovery behavior | Re-index from source; withdraw version; decline to answer |
| Observability | Freshness, empty results, index lag |
| Verification | Retrieval evaluation, cross-tenant and deletion tests |

## S5 AI Model Gateway

| Attribute | Specification |
|---|---|
| Mission | Be the only governed route to models |
| Scope | Invocation, validation, registry, budgets, routing |
| Explicit exclusions | Business logic, tool execution, decisions |
| Data ownership | Model registry, prompt versions, usage records |
| Authority ownership | Which model versions may be used |
| Inputs and outputs | In: typed request. Out: validated result or typed failure |
| API and event contracts | IF-04; event model.invoked |
| Dependencies | External providers, S12 |
| Security boundaries | Provider untrusted; redaction; no business credentials |
| Failure modes | Outage, timeout, malformed output, budget exhausted, model change |
| Recovery behavior | Bounded retry, approved fallback, hand to human |
| Observability | Latency, tokens, cost, validation failures |
| Verification | Fault and schema tests, dependency test, evaluation gate |

## S6 Decision Intelligence

| Attribute | Specification |
|---|---|
| Mission | Propose a structured resolution |
| Scope | Recommendation and proposed action from context |
| Explicit exclusions | Deciding, approving, executing |
| Data ownership | Recommendations with inputs and model versions |
| Authority ownership | None |
| Inputs and outputs | In: context, passages. Out: recommendation |
| API and event contracts | IF-05, IF-06; event recommendation.proposed |
| Dependencies | S2, S4, S5 |
| Security boundaries | Read-only tools; all inputs untrusted |
| Failure modes | Invalid, unsupported or injected output |
| Recovery behavior | Discard and escalate; case continues manually |
| Observability | Acceptance, override, rejection rates |
| Verification | Evaluation, red team, forgery tests |

## S7 Deterministic Policy and Authorization

| Attribute | Specification |
|---|---|
| Mission | Decide what is permitted |
| Scope | Rules, decisions, approvals, limits, stop switches |
| Explicit exclusions | Model calls; performing actions |
| Data ownership | Policies, decisions, approvals, authorized actions, limits |
| Authority ownership | Sole business authorization |
| Inputs and outputs | In: proposed action, facts. Out: permit, deny or require approval |
| API and event contracts | IF-06, IF-07; events decision.made, approval.recorded, stop.changed |
| Dependencies | Identity, S12; no dependency on S5 or S6 code |
| Security boundaries | Separation of duties, parameter hash, expiry |
| Failure modes | Missing fact, rule conflict, unavailable store, race on limits |
| Recovery behavior | Fail closed; re-evaluate at dispatch; locked limit checks |
| Observability | Decision mix, denials, approval age |
| Verification | Property, conflict, tamper, bypass, concurrency tests |

## S8 Durable Workflow Orchestration

| Attribute | Specification |
|---|---|
| Mission | Drive cases to a known end state |
| Scope | State, timers, retries, compensation, cancellation |
| Explicit exclusions | Authorization decisions; provider calls outside S9 |
| Data ownership | Workflow instances and history |
| Authority ownership | Workflow state |
| Inputs and outputs | In: events, approvals. Out: commands |
| API and event contracts | IF-10; events workflow.state_changed |
| Dependencies | S7, S9, S10 |
| Security boundaries | Tenant context per task; no model authority |
| Failure modes | Crash, stuck instance, version change, duplicate event |
| Recovery behavior | Resume from state; timers; needs_human; reconcile before resume |
| Observability | Age by state, retries, stuck count |
| Verification | Crash-at-every-step, duplicate, version tests |

## S9 Integration Fabric and Execution Gateway

| Attribute | Specification |
|---|---|
| Mission | Perform and observe external effects safely |
| Scope | Connectors, gateway, verification reads, reconciliation |
| Explicit exclusions | Policy; holding business truth for external systems |
| Data ownership | Connector config, credential references, attempts, external references |
| Authority ownership | Whether an attempt was made and what was returned |
| Inputs and outputs | In: authorized action. Out: acknowledged, verified, failed or unknown |
| API and event contracts | IF-07, IF-08; events action.dispatched, verified, unknown |
| Dependencies | S7, S10, S12, external providers |
| Security boundaries | Credentials only in the worker process; egress allow-list |
| Failure modes | Timeout, rate limit, partial success, provider change, stolen credential |
| Recovery behavior | Circuit breaker, backoff, reconcile before retry, revoke and rotate |
| Observability | Error rate, unknown count and age, health |
| Verification | Certification suite and provider simulator |

## S10 Execution Ledger and Evidence

| Attribute | Specification |
|---|---|
| Mission | Preserve attributable history |
| Scope | Decision, approval, attempt, verification, correction records |
| Explicit exclusions | Being current business state; storing erasable personal data |
| Data ownership | Evidence records and checkpoints |
| Authority ownership | History of what happened |
| Inputs and outputs | In: records. Out: audit queries |
| API and event contracts | IF-09 |
| Dependencies | S12, database |
| Security boundaries | Insert-only role; separate read permission |
| Failure modes | Write failure, tampering, contention on the chain |
| Recovery behavior | Block dispatch; restore and verify chain; append correction |
| Observability | Append latency, failures, chain checks |
| Verification | Tamper, write-failure, independent verification tests |

## S11 Outcome Analytics

| Attribute | Specification |
|---|---|
| Mission | Measure outcomes honestly |
| Scope | Metrics, lineage, reports, later economics |
| Explicit exclusions | Operational writes; unsupported impact claims |
| Data ownership | Projections and metric definitions |
| Authority ownership | Metric definitions |
| Inputs and outputs | In: events, evidence. Out: reports |
| API and event contracts | reporting API; consumes all events |
| Dependencies | S10, event store |
| Security boundaries | Tenant-scoped; export permission |
| Failure modes | Lag, double count, definition drift |
| Recovery behavior | Rebuild from events |
| Observability | Projection lag, recompute difference |
| Verification | Recomputation and isolation tests |

## S12 Reliability and Governance Control Plane

| Attribute | Specification |
|---|---|
| Mission | Keep tenants, configuration and operations controlled |
| Scope | Tenancy, configuration, entitlements, retention, telemetry, emergency controls |
| Explicit exclusions | Business decisions on customer cases |
| Data ownership | Tenants, configuration versions, entitlements, retention rules |
| Authority ownership | Tenant lifecycle and platform configuration |
| Inputs and outputs | In: admin actions. Out: configuration, lifecycle events |
| API and event contracts | admin API; events tenant.* and config.published |
| Dependencies | Identity |
| Security boundaries | Privileged access; dual control for risk-raising changes |
| Failure modes | Bad configuration, admin compromise, telemetry loss |
| Recovery behavior | Roll back version; break-glass; serve last known good for reads, deny privileged writes |
| Observability | Admin actions, configuration changes, alert health |
| Verification | Privilege, lifecycle, rollback tests |
