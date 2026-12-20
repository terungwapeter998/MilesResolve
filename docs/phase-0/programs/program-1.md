# Program I — Constitution, Mission and Architecture Governance (Phases 1–4)

Status: PROPOSED. Not authorized.

## Charter

| Element | Content |
|---------|---------|
| Mission and scope | Fix what the system is, may do, how it is structured and how that changes |
| Exclusions | Product features, data schemas, production infrastructure |
| Requirements | SR-01–SR-04 |
| Architecture | Module boundaries and dependency rules (`03`) |
| Prerequisites | Phase 0 approval; decisions OD-01 to OD-05 |
| Work packages | The four phases below |
| Data and authority | Owns documents, ADRs, pipeline configuration; no business data |
| Security and privacy | Threat model, repository protection, supply chain |
| Reliability and failure | A broken gate must block merges, not pass them |
| Implementation | Documents first, then a walking skeleton: one module, one test, full pipeline |
| Verification | Each gate shown to fail on a deliberate violation |
| Artifacts | constitution, SRS, traceability, architecture description, threat model, CI/CD specification; per phase in [work-items.md](work-items.md) |
| Unresolved decisions | OD-01 to OD-05; team capacity |
| Exit gates | Program I row, `06` §4 |
| Risks | Over-documentation delaying evidence; single-person review |
| Change control | `11` §2 |

Phase 0 already drafts much of Phases 1–3. Those phases refine and get approval; they do not rewrite.

## Phase 1 — System Constitution and Mission
- **Scope:** approve constitution, mission, measurable outcomes, system context, system requirements, traceability.
- **Depends:** Phase 0. **Work:** WP1.1 resolve open decisions; WP1.2 baseline requirements; WP1.3 tag the baseline.
- **Outputs:** System Constitution, Mission Definition, SRS, context model, traceability matrix.
- **Accept when:** owner has approved each document; every SR has a source and verification method; baseline is tagged.

## Phase 2 — Architecture and Domain Boundaries
- **Scope:** contexts, subsystems, ownership, dependency direction, API and event boundaries, fitness functions, ADRs.
- **Depends:** 1. **Work:** WP2.1 domain model workshop; WP2.2 ADR-001, 002; WP2.3 executable dependency rules.
- **Outputs:** architecture description, domain map, component model, dependency map, interface inventory, ADR register.
- **Accept when:** a deliberately forbidden import (intelligence → execution) fails CI; each critical fact has one owner.

## Phase 3 — Threat Model, Zero Trust, Privacy
- **Scope:** assets, boundaries, actors, abuse cases, tenant threats, service trust, prompt injection, retrieval poisoning, credentials, keys, classification.
- **Depends:** 1; iterates with 2. **Work:** WP3.1 threat workshop per boundary; WP3.2 abuse-case tests as specifications; WP3.3 jurisdiction and privacy inputs.
- **Outputs:** threat model, security and privacy architecture, abuse-case register, security traceability.
- **Accept when:** every boundary has threats, treatments and a test or an explicitly accepted risk; a second reviewer has challenged it.

## Phase 4 — Engineering Platform and Supply Chain
- **Scope:** repository conventions, environments, build, CI/CD security, dependencies, composition analysis, provenance, review, branch and release controls, infrastructure as code, documentation standards, tracing and logging scaffold, test and replay harness.
- **Depends:** 2. **Work:** WP4.1 skeleton and toolchain; WP4.2 CI with type check, lint, test, dependency and secret scanning; WP4.3 branch protection; WP4.4 reproducible build.
- **Outputs:** platform architecture, repository governance, CI/CD specification, supply-chain requirements, release standard.
- **Accept when:** a clean checkout builds and tests with one command; CI blocks a failing test, a planted fake secret and a vulnerable dependency; direct pushes to `main` are refused (verified on GitHub).

Work items with acceptance evidence for each phase: [work-items.md](work-items.md).
