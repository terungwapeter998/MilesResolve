# Data Integrity, Failure Analysis, AI Containment, Execution and Reliability

Deliverables 41–45. Status: **PROPOSED**.

## 1. Data integrity and consistency (41)

- Strong consistency within one database transaction for state, evidence and outbox. Eventual consistency for projections and search, each with a rebuild path.
- External state is never assumed consistent with ours: store observations with source and observed-at time; re-read before acting on anything material.
- Money: integer minor units plus ISO currency; no floating point; rounding rules explicit; no cross-currency arithmetic without a recorded rate.
- Time: store UTC instants; keep the tenant time zone for business rules; policies take time as an input, so replay is deterministic.
- Uniqueness constraints on idempotency keys, provider message IDs and external references, scoped by tenant.
- Optimistic concurrency on aggregates; serialized or locked evaluation for cumulative limits.
- Migrations: reviewed, forward-tested on seeded data, expand-then-contract, destructive steps only with approval and a restore point.
- Corrections add linked records. History is not overwritten.

## 2. Distributed systems failure analysis (42)

| Failure | Effect if unhandled | Behaviour required | Test |
|---------|--------------------|--------------------|------|
| Duplicate request or webhook | Double action | Idempotency key and unique constraint | Concurrent duplicates |
| Out-of-order events | Stale state wins | Version checks per aggregate | Shuffled delivery |
| Crash between commit and publish | Lost event | Outbox | Kill test |
| Crash after external call, before recording | Unknown effect retried | Record intent before dispatch; reconcile | Kill test |
| Timeout from provider | Assumed failure | State `unknown`, reconcile | Lost response |
| Acknowledged, never applied | False resolution | Verification read; deadline; escalate | No-effect simulation |
| Provider outage or rate limit | Retry storm | Backoff with jitter, circuit breaker, caps | Fault injection |
| Model provider outage | Cases stall | Human queue | Fault injection |
| Database unavailable | Partial processing | No dispatch without persisted intent and evidence | Outage test |
| Queue growth | Resource exhaustion | Limits, backpressure, dead-letter, alerts | Load test |
| Approval arrives after facts changed | Wrong action | Re-evaluate at dispatch | Changed-order test |
| Human acts directly in the external system meanwhile | Double refund | Re-read before dispatch; reconcile | Race test; a window remains, so provider-side limits matter |
| Restore from backup | Completed actions re-run | Reconcile with external state before workers resume | Restore drill |
| Clock skew | Wrong expiry | One authoritative clock for decisions | Skew test |

No exactly-once external effect is promised.

## 3. AI governance and containment (43)

1. Model output is untrusted: schema-validated, bounded, never executed as code or query.
2. Models and agents get no credentials and, initially, only read tools.
3. Tool calls are authorized as the acting user within the tenant, never with a broader service identity.
4. Content from customers and documents is delimited as data. Delimiting is not a security control; the control is that no authority is reachable from the model.
5. Confidence never authorizes and never promotes autonomy.
6. Models, prompts, tools and datasets are versioned; promotion needs evaluation, approval, monitoring and rollback.
7. Budgets for steps, tokens, time and cost per case and tenant.
8. Operator corrections enter review; they do not change production policy.
9. Predictions are labelled and kept separate from facts.

## 4. Execution and outcome verification (44)

- **Request → decision → authorized action → intent recorded → dispatch → acknowledgement → verification → evidence → customer message.**
- A **resolution contract** states the customer objective, permitted actions, required approval, required evidence, acceptance criteria, pending and failure states, recovery path and communication duty.
- Verification reads the system of record through a separate read operation, or receives a signed event, with a deadline. The write response alone is not evidence.
- Customer messages match the state: requested, submitted, confirmed. "Refunded" means the refund is recorded by the payment system, not that the money has reached the customer's account.
- Retry only when provider idempotency is proven or absence of effect is established. Otherwise a human decides.
- Compensation is a new authorized action, not a rollback.

## 5. Observability and reliability requirements (45)

- Every request, event, job, model call and action carries correlation, causation and tenant IDs.
- Structured logs without secrets or personal data; metrics for queue age, unknown outcomes, verification latency, policy denials, model failures and cost; traces across API, worker and connector.
- Alerts on: any `unknown` older than its deadline; ledger chain failure; isolation-policy violation; dead-letter growth; budget exhaustion.
- Health and readiness checks; bounded queues and timeouts everywhere.
- SLOs, error budgets, RPO and RTO are set in Phase 27 from measured baselines and business tolerance.
