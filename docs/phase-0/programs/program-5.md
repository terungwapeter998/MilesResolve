# Program V — Product, Human Operations and Integrations (Phases 20–25)

Status: PROPOSED. Not authorized.

## Charter

| Element | Content |
|---------|---------|
| Mission and scope | Operational product: cases, workspace, connectors, configuration, channels, analytics |
| Exclusions | Helpdesk replacement, voice, marketplaces, any path around Program IV |
| Requirements | SR-29–SR-35 |
| Architecture | Case context, web client, S9, S11 |
| Prerequisites | Program IV exit for write features; II–III for read features |
| Work packages | The six phases below |
| Data and authority | Cases, routing, connector and tenant configuration, projections |
| Security and privacy | Least data on screen, consent, credential governance |
| Reliability and failure | Connector outage visible and contained; queues bounded |
| Implementation | Thin vertical slice first (read-only, then approved refund), then widen |
| Verification | End-to-end, accessibility, usability, connector certification, metric recomputation |
| Artifacts | support, UX, integration, configuration, omnichannel and analytics specifications; per phase in [work-items.md](work-items.md) |
| Unresolved decisions | Helpdesk choice; per-field authority for case status; first channels |
| Exit gates | Program V row and IG-4, `06` §4 |
| Risks | Breadth before proof; dependence on third-party platforms |
| Change control | `11` §2 |

## Phase 20 — Support, Ticket Lifecycle, Triage, Resolution
- **Scope:** case lifecycle, association, routing, priority, service levels, resolution workflows, escalation, reopening, communication history, resolution evidence.
- **Depends:** 7, 9, 17. **Work:** WP20.1 state machine; WP20.2 routing; WP20.3 SLA timers; WP20.4 helpdesk synchronization with a single authority per field.
- **Outputs:** domain architecture, lifecycle and resolution specifications, acceptance tests.
- **Accept when:** a case cannot be resolved without its contract's evidence; reopening preserves history; helpdesk synchronization cannot create competing status.

## Phase 21 — Workspace, Copilot, Command Center
- **Scope:** workspace, context, case views, recommendations, approvals, action status, queues, supervisor controls, audit views, accessibility.
- **Depends:** 16, 19, 20. **Work:** WP21.1 case view; WP21.2 approval and status; WP21.3 supervisor and stop controls; WP21.4 exception handling and controlled corrections.
- **Outputs:** UX architecture, interface specifications, approval interaction model, usability plan.
- **Accept when:** the approver sees exact parameters that are then executed; pending, unknown and verified are visibly distinct; core flows meet WCAG 2.2 AA; recommendations are labelled as AI proposals.

## Phase 22 — Integration Fabric and Connectors
- **Scope:** connector architecture, provider authentication, credential isolation, webhook verification, rate limits, retry, health, normalization, versioning, tenant configuration, containment, certification.
- **Depends:** 8, 18. **Work:** WP22.1 generalise the port; WP22.2 certification suite; WP22.3 helpdesk and email connectors.
- **Outputs:** integration architecture, contracts, credential governance, verification suite.
- **Accept when:** each production connector passes certification; scopes are minimal and documented; one failing connector does not stall others.

## Phase 23 — Configuration and Onboarding
- **Scope:** boundaries, workflow and policy configuration, validation, versioning, rollback, change approval, permissions, invariant protection, simulation, audit; guided onboarding with read-only first and shadow mode.
- **Depends:** 14, 15, 17. **Work:** WP23.1 versioned configuration; WP23.2 simulation before publish; WP23.3 onboarding.
- **Outputs:** configuration architecture, workflow and policy specifications, assurance plan.
- **Accept when:** no configuration can disable tenancy, approval floors, evidence or verification (negative tests); publish requires approval; rollback restores the earlier behaviour.

## Phase 24 — Omnichannel Continuity
- **Scope:** channel abstraction, correlation, continuity, delivery behaviour, identity continuity, channel escalation, failures, preferences, consent, observability.
- **Depends:** 9, 20, 22. **Work:** WP24.1 channel port; WP24.2 second channel; WP24.3 consent.
- **Outputs:** omnichannel architecture, channel contracts, continuity model, verification strategy.
- **Accept when:** a conversation moves between two channels without merging different customers; opt-outs are honoured; failed delivery is visible and not duplicated.

## Phase 25 — Outcome Intelligence, Analytics, Attribution
- **Scope:** metrics, lineage, operational models, tenant analytics, effectiveness, automation quality, experience, economics, attribution, prediction, claim discipline.
- **Depends:** 19, 20. **Work:** WP25.1 metric registry; WP25.2 projections; WP25.3 baseline measurement.
- **Outputs:** analytics architecture, metric definitions, lineage model, validation framework.
- **Accept when:** each metric has numerator, denominator, source and window; recomputation from events matches; no AI-impact claim lacks a baseline or comparison.

Work items with acceptance evidence for each phase: [work-items.md](work-items.md).
