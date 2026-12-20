# Program VI — Enterprise Governance, Reliability and Operations (Phases 26–28)

Status: PROPOSED. Not authorized. Its constraints apply from Program I; this program completes and proves them.

## Charter

| Element | Content |
|---------|---------|
| Mission and scope | Governance, operational resilience, commercial controls |
| Exclusions | Certification claims; multi-region |
| Requirements | SR-36–SR-40 |
| Architecture | S12 and cross-cutting operations |
| Prerequisites | Working Program V slice |
| Work packages | The three phases below |
| Data and authority | Retention rules, incidents, entitlements, usage records |
| Security and privacy | Privacy requests, legal hold, administrative audit |
| Reliability and failure | SLOs, restore, disaster recovery, dependency failure |
| Implementation | Drills and evidence, not documents alone |
| Verification | Restore, chaos, load, deletion, metering reconciliation |
| Artifacts | governance, SRE and entitlement architectures; per phase in [work-items.md](work-items.md) |
| Unresolved decisions | Jurisdictions; SLO, RPO and RTO; on-call; billing provider |
| Exit gates | Program VI row and IG-5, `06` §4 |
| Risks | Unknown jurisdictions; no on-call capacity |
| Change control | `11` §2 |

## Phase 26 — Governance, Privacy, Retention, Compliance Evidence
- **Scope:** classification, retention, deletion, legal hold, privacy requests, access governance, evidence collection, policy ownership, reviews, jurisdiction mapping, implemented versus claimed.
- **Depends:** 7, 19, OD-09. **Work:** WP26.1 data inventory; WP26.2 deletion and export; WP26.3 control-evidence collection.
- **Outputs:** governance architecture, privacy-control matrix, retention specification, evidence framework.
- **Accept when:** an erasure request removes personal data from every store, index and backup policy without breaking ledger verification; legal hold blocks deletion; each control claim links to evidence.

## Phase 27 — Observability, SRE, Resilience, Disaster Recovery
- **Scope:** SLIs, SLOs, tracing, logs, metrics, alerts, incidents, capacity, backup, restore, DR, RPO and RTO, dependency failure, chaos, readiness gates.
- **Depends:** 4, 17, a running system. **Work:** WP27.1 SLOs from measured baselines; WP27.2 runbooks; WP27.3 restore and DR drills.
- **Outputs:** SRE architecture, observability specification, reliability objectives, incident procedures, DR verification.
- **Accept when:** restore meets approved RPO and RTO with chain verification; restored workflows do not re-execute completed actions; each critical alert has an owner and runbook; load test meets the approved profile.

## Phase 28 — Administration, Entitlements, Metering, Commercial Controls
- **Scope:** administration, subscriptions, entitlements, enforcement, usage, metering accuracy, quotas, commercial configuration, billing evidence, plan changes, suspension, audit.
- **Depends:** 5, 6, 8. **Work:** WP28.1 entitlement checks server-side; WP28.2 idempotent usage records; WP28.3 reconciliation.
- **Outputs:** entitlement architecture, metering model, administration specification, verification plan.
- **Accept when:** duplicate events do not double-bill; usage reconciles to source events; suspension stops new actions while preserving evidence and reconciling in-flight work.

Work items with acceptance evidence for each phase: [work-items.md](work-items.md).
