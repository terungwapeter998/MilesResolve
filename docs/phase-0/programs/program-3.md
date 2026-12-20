# Program III — Customer Context, Knowledge and AI Intelligence (Phases 9–14)

Status: PROPOSED. Not authorized. This program never holds business authority.

## Charter

| Element | Content |
|---------|---------|
| Mission and scope | Understand interactions; give grounded, contained AI assistance |
| Exclusions | Authorization, execution, write tools, model training |
| Requirements | SR-13–SR-20 |
| Architecture | context, knowledge, ai-gateway, decision modules (S2–S6) |
| Prerequisites | Program II exit; ADR-006 |
| Work packages | The six phases; harness (14) starts first |
| Data and authority | Identity links, derived signals, knowledge, recommendations; authority only over identity links and publication state |
| Security and privacy | Injection, poisoning, leakage across tenants, provider data handling |
| Reliability and failure | Model or retrieval outage degrades to human handling |
| Implementation | 12 → 14 → 9, 10, 11 → 13 |
| Verification | Versioned datasets with thresholds, red team, containment tests |
| Artifacts | identity, conversation, knowledge, gateway, agent and evaluation specifications; per phase in [work-items.md](work-items.md) |
| Unresolved decisions | ADR-006; model provider; data for evaluation; customer verification method (T-06) |
| Exit gates | Program III row and IG-2, `06` §4 |
| Risks | No representative data before a pilot; provider cost and change |
| Change control | Model, prompt or tool changes pass evaluation before promotion |

Thresholds are set and approved **before** the evaluation run they judge.

## Phase 9 — Customer Identity Resolution and Truth Layer
- **Scope:** identifiers, resolution rules, ambiguity, merge prevention, history, source precedence, freshness, correction, tenant-scoped access.
- **Depends:** 8. **Work:** WP9.1 deterministic matching; WP9.2 context assembly with provenance; WP9.3 conflict handling.
- **Outputs:** identity architecture, truth-layer model, resolution policy, quality plan.
- **Accept when:** an adversarial set yields zero false merges; uncertain matches surface as uncertain; each context field shows source and time.

## Phase 10 — Conversation Understanding and Multilingual
- **Scope:** normalization, language ID, intent, entities, sentiment, urgency, summary, uncertainty, structured outputs, provenance.
- **Depends:** 8, 12, 14 harness. **Work:** WP10.1 contracts; WP10.2 extraction; WP10.3 per-language evaluation.
- **Outputs:** architecture, processing contracts, language policy, evaluation specification.
- **Accept when:** each *supported* language meets approved thresholds on representative data; unsupported languages route to a human; invalid model output is rejected.

## Phase 11 — Knowledge Intelligence and Retrieval
- **Scope:** source registry, ingestion, indexing, attribution, versions, freshness, access control, poisoning, deletion, re-index, retrieval evaluation, grounding.
- **Depends:** 5, 12, 14 harness. **Work:** WP11.1 lifecycle states; WP11.2 ACL-filtered retrieval; WP11.3 deletion propagation.
- **Outputs:** architecture, ingestion contracts, retrieval policy, lifecycle specification, evaluation plan.
- **Accept when:** no cross-tenant or unauthorized passage is retrievable; withdrawn or deleted content stops appearing; answers cite sources or decline.

## Phase 12 — AI Model Gateway and Provider Governance
- **Scope:** provider abstraction, registry, structured invocation, validation, selection, fallback, budgets, timeouts, versions, sensitive data, audit.
- **Depends:** 4, 5. **Work:** WP12.1 port and one provider; WP12.2 budgets and logging; WP12.3 second provider or recorded fake.
- **Outputs:** gateway architecture, provider contracts, governance policy, AI risk register.
- **Accept when:** no other module can call a provider (dependency test); timeouts, malformed output and budget exhaustion fail safely; provider data terms are recorded.

## Phase 13 — Agent Orchestration, Tools and Containment
- **Scope:** agent roles, bounded tasks, tool schemas and authorization, no credential access, call validation, context isolation, injection containment, budgets, handoff.
- **Depends:** 12, 14. **Work:** WP13.1 tool registry, read-only tools; WP13.2 limits; WP13.3 escalation.
- **Outputs:** agent architecture, tool registry specification, orchestration contracts, containment plan.
- **Accept when:** injected instructions in messages or documents cannot widen tool scope, cross tenants or produce an authorized action; budgets terminate loops.

## Phase 14 — AI Evaluation, Red Team, Continuous Quality
- **Scope:** datasets, quality and safety metrics, grounding, adversarial cases, retrieval, multilingual, regression, model-change evaluation, monitoring, rollback; simulation and replay without production effects.
- **Depends:** 4, 12. **Work:** WP14.1 harness and dataset governance; WP14.2 red-team suite; WP14.3 shadow mode.
- **Outputs:** evaluation framework, red-team scenarios, benchmarks, release gates, monitoring strategy.
- **Accept when:** a deliberately degraded prompt is blocked by the gate; replay cannot reach any write path; dataset provenance and consent are recorded.

Work items with acceptance evidence for each phase: [work-items.md](work-items.md).
