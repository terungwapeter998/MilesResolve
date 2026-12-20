# Stop Conditions, Dependency Failure and Dependency Validation

## 1. Stop conditions (directive §18)

State at 2026-12-20. "Not triggered" means not triggered by the current evidence, not that it cannot occur.

| # | Condition | State | Affected | Evidence and impact | Proposed resolution | Approval needed |
|---|-----------|-------|----------|---------------------|---------------------|-----------------|
| 1 | Repository contradicts an assumption | **TRIGGERED** | §6, deliverables 10–15 | At `f3f6dfa` the repository held only a README; nothing to reconstruct | Treat as greenfield | OD-01 |
| 2 | Critical requirement without owner | **TRIGGERED** | All critical SRs | Components are assigned; no person or team is | Name owners at program entry | OD-06 |
| 3 | Consequential action without deterministic authorization path | Not triggered | SR-21–23 | Design has one path via S7 | Keep IG-2, IG-3 | — |
| 4 | Tenant isolation cannot be demonstrated | **TRIGGERED** | SR-05 | No implementation | Phase 5 adversarial suite | Program II entry |
| 5 | Uncontrolled trust boundary | Not triggered | T-19, T-20 | Webhook tenant attribution needs cross-check | Treatment in `08` | Phase 8 |
| 6 | AI granted authority without control model | Not triggered | SR-19 | None granted | — | — |
| 7 | Duplicate or untraceable effects possible | **OPEN** | SR-25 | Only Shopify refund keys have support, a vendor statement not yet tested; other writes unknown | No automation of a write until its idempotency and read-back are verified | Per action |
| 8 | Critical outcome cannot be verified | **OPEN** | SR-26 | Read-back method and latency unverified | Spike before Phase 18 | Per action |
| 9 | Ambiguous ownership or consistency | **OPEN** | SR-29 | Case status between helpdesk and MilesResolve undecided | Decide per field in Phase 20 | ADR |
| 10 | Material risk without treatment | **OPEN** | T-06 | Customer verification method per channel is not designed | Design in Phase 9; no consequential action before it | Phase 9 |
| 11 | External dependency without failure behavior | Not triggered | §2 below | Each listed | — | — |
| 12 | Technology decided without evidence | Not triggered | ADRs | None approved | — | — |
| 13 | Change would destroy existing work | Not triggered | — | Only new files added | — | — |
| 14 | Required approval not granted | **TRIGGERED** | All programs | Phase 0 unapproved | Owner review | Gate 0.11 |
| 15 | Criteria weakened to conceal failure | Not triggered | — | No tests run | — | — |

## 2. External dependency failure behavior

| Dependency | Failure | Behavior | Recovery |
|-----------|---------|----------|----------|
| Commerce (Shopify) | Outage, rate limit | Hold actions; reads show age | Backoff; reconcile |
| Commerce webhooks | Missed, duplicated, subscription removed | Dedup; alert | Poll since last cursor; resubscribe |
| Helpdesk | Outage | Cases continue internally; sync queued | Replay sync |
| Email | Delay, bounce | Visible delivery state | Idempotent resend |
| Fulfillment, carrier | Stale or missing tracking | Say unknown | Re-poll |
| Payments, subscriptions | Unknown outcome | `unknown`, no retry without proof | Read-back, human |
| Knowledge sources | Unavailable | Serve published versions until expiry | Re-sync |
| Model provider | Outage, degraded | Human queue | Approved fallback |
| Identity provider | Outage | No new sign-ins; fail closed | Break-glass with audit |
| Database | Unavailable | No dispatch | Restore, verify chain, reconcile |
| Secrets/KMS | Unavailable | No dispatch | Retry |
| Workflow engine | Outage | Work pauses | Resume from state |
| Object storage | Unavailable | Do not acknowledge interactions with attachments | Sender retries |

## 3. Validation of the directive's dependency hypotheses (§16)

Checked by reasoning over the design, not by implementation.

| Hypothesis | Verdict | Refinement |
|-----------|---------|------------|
| I governs all | Holds | CI and tracing must exist before II (D-5) |
| II founds the rest | Holds | Audit primitive and case model move into II (D-3, D-9) |
| III needs II | Holds | Evaluation harness starts first inside III (D-8) |
| IV needs data, identity, policy, integration | Holds, with a cycle | Connector port moves into IV (D-1) |
| V needs platform, intelligence, decision, execution | Partly | Read-only V work needs no IV |
| VI influences earlier design | Holds | Classification, retention, observability become entry criteria (D-4, D-5) |
| VII needs validated requirements | Holds | Region attribute only, earlier (D-6) |
| VIII assesses everything | Holds | Add small independent reviews at IG-1, IG-3, IG-4 |

## 4. Candidate integrations and capabilities (directive §13)

All integrations are **candidates pending validation**: Shopify, Zendesk or Gorgias, email, fulfillment, knowledge sources, payment and subscription systems. Any future voice capability goes through the same interaction, authorization, execution, evidence and governance boundaries; it is not a separate authority or architecture.
