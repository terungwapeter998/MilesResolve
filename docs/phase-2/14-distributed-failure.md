# Distributed Systems Failure Model and Failure-Domain Map

| Field | Value |
|---|---|
| Document ID | P2-D38, D39 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | ADR-004, ADR-005, ADR-017 |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverables 38 and 39; directive §19. The monolith is still distributed: it has two or more processes, a database and external providers. A database transaction protects nothing at a provider. Per-dependency degraded behaviour is in `docs/phase-1/15-failure-and-degradation.md`. Recovery at every execution state is the last column of the state table in `13-authority-and-execution.md`.

## 1. Failure model

### Network partition

- **Signal:** No answer from a peer
- **Consistency assumption:** Calls time out, never imply failure
- **Recovery boundary:** Per call
- **Durable state relied on:** Persisted state
- **Backpressure:** Queue instead of spinning
- **Idempotency ownership:** Intent key
- **Reconciliation responsibility:** Reconciler
- **Circuit breaking:** Breaker per connector
- **Resource isolation:** Connector pool

### Partial failure

- **Signal:** Some steps done
- **Consistency assumption:** Each step durable
- **Recovery boundary:** Per step
- **Durable state relied on:** Workflow resume
- **Backpressure:** Pause downstream
- **Idempotency ownership:** Per step
- **Reconciliation responsibility:** Workflow and reconciler
- **Circuit breaking:** Breaker
- **Resource isolation:** Per module

### Timeout

- **Signal:** Deadline passed
- **Consistency assumption:** Outcome unknown
- **Recovery boundary:** Per call
- **Durable state relied on:** Attempt state
- **Backpressure:** Bounded concurrency
- **Idempotency ownership:** Intent key
- **Reconciliation responsibility:** Execution
- **Circuit breaking:** Open on rate
- **Resource isolation:** Per connector

### Retries

- **Signal:** Repeat work
- **Consistency assumption:** Bounded, backoff, jitter
- **Recovery boundary:** Per step
- **Durable state relied on:** Retry count persisted
- **Backpressure:** Retry budget
- **Idempotency ownership:** Consumer and intent
- **Reconciliation responsibility:** Owning module
- **Circuit breaking:** Stop on budget
- **Resource isolation:** Separate retry queue

### Duplicate messages

- **Signal:** Same ID twice
- **Consistency assumption:** At least once
- **Recovery boundary:** Consumer
- **Durable state relied on:** Inbox
- **Backpressure:** None needed
- **Idempotency ownership:** Inbox
- **Reconciliation responsibility:** Consumer
- **Circuit breaking:** None
- **Resource isolation:** None

### Out-of-order events

- **Signal:** Older after newer
- **Consistency assumption:** Order per aggregate only
- **Recovery boundary:** Consumer
- **Durable state relied on:** Aggregate version
- **Backpressure:** None
- **Idempotency ownership:** Version check
- **Reconciliation responsibility:** Consumer re-reads
- **Circuit breaking:** None
- **Resource isolation:** None

### Concurrent operations

- **Signal:** Two requests for one resource
- **Consistency assumption:** Database constraints
- **Recovery boundary:** Transaction
- **Durable state relied on:** Constraints and locks
- **Backpressure:** Lock timeout
- **Idempotency ownership:** Unique open intent; limit reservation
- **Reconciliation responsibility:** Decision and Execution
- **Circuit breaking:** None
- **Resource isolation:** Row level

### Worker termination

- **Signal:** Missed lease
- **Consistency assumption:** Leases expire
- **Recovery boundary:** Process
- **Durable state relied on:** State and intent
- **Backpressure:** Leases
- **Idempotency ownership:** dispatching state
- **Reconciliation responsibility:** Recovery sweep
- **Circuit breaking:** None
- **Resource isolation:** Several workers

### Stale reads

- **Signal:** Old observation
- **Consistency assumption:** Facts carry time
- **Recovery boundary:** Request
- **Durable state relied on:** Observation time
- **Backpressure:** Refresh limits
- **Idempotency ownership:** Re-read before effect
- **Reconciliation responsibility:** Decision
- **Circuit breaking:** None
- **Resource isolation:** None

### Provider inconsistency

- **Signal:** Mismatch
- **Consistency assumption:** Source of record wins for its facts
- **Recovery boundary:** Record
- **Durable state relied on:** Both observations
- **Backpressure:** Block actions on record
- **Idempotency ownership:** Not applicable
- **Reconciliation responsibility:** Reconciler and human
- **Circuit breaking:** Per record
- **Resource isolation:** Per tenant connection

### Clock skew

- **Signal:** Time comparisons disagree
- **Consistency assumption:** Database time is authoritative
- **Recovery boundary:** Database
- **Durable state relied on:** Server timestamps
- **Backpressure:** None
- **Idempotency ownership:** Not applicable
- **Reconciliation responsibility:** Platform
- **Circuit breaking:** None
- **Resource isolation:** None

### Queue saturation

- **Signal:** Depth and age
- **Consistency assumption:** Refuse new before dropping
- **Recovery boundary:** Queue
- **Durable state relied on:** Accepted rows
- **Backpressure:** Per-tenant quotas and fairness
- **Idempotency ownership:** Not applicable
- **Reconciliation responsibility:** Operations
- **Circuit breaking:** Shed low priority
- **Resource isolation:** Per-tenant limits

### Cascading failure

- **Signal:** Latency spreads
- **Consistency assumption:** No external call in a transaction
- **Recovery boundary:** Module
- **Durable state relied on:** State
- **Backpressure:** Deadlines and limits
- **Idempotency ownership:** Not applicable
- **Reconciliation responsibility:** Operations
- **Circuit breaking:** Breakers
- **Resource isolation:** Bulkheads and pool caps

### Split brain

- **Signal:** Two dispatchers or database primaries
- **Consistency assumption:** Managed database fencing assumed; leader by lease
- **Recovery boundary:** Database
- **Durable state relied on:** Claim rows
- **Backpressure:** Claim is conditional update
- **Idempotency ownership:** Claim uniqueness
- **Reconciliation responsibility:** Operations
- **Circuit breaking:** Stop workers on doubt
- **Resource isolation:** One primary

## 2. Failure domains and recovery responsibility

| Domain | Blast radius | Degraded behaviour | Recovery owner | What survives it |
|---|---|---|---|---|
| Database | All modules, all tenants | No writes, no dispatch | Operations: failover, restore | Evidence, state |
| Worker fleet | Async work, execution | Delays; API reads continue | Workflow and execution owners | Leases |
| API process | Interactive use, intake | Providers redeliver; workers continue | Operations | Inbox |
| One provider connector | Actions and facts of that provider | Actions held | BC-12 and BC-11 | Breaker |
| Model provider | AI assistance | Manual handling | BC-07 | None |
| Identity provider | New sign-ins | Existing sessions until expiry | BC-02 | Sessions |
| Secret or key service | Provider calls, evidence decryption | Calls halt | Operations | Short credential cache |
| Object storage | Attachments, documents | Cases continue without files | Operations | Metadata |
| One tenant workload | That tenant; neighbours if unbounded | Quotas contain | BC-01 | Per-tenant limits |
| Region | Everything | Outage until restore | Operations | Backups |

**Accepted concentration:** one database is one failure domain for operations and evidence. Splitting it would break atomic evidence. This needs owner acceptance (P2-RISK-02).
