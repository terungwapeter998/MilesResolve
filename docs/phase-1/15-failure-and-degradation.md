# System Failure and Degradation Requirements

| Field | Value |
|---|---|
| Document ID | P1-D27 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | MRS-REL-001, MRS-REL-011 to 017 |
| Related decisions | None |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 27; directive §15. Default is fail closed when authority, tenant scope or execution integrity cannot be established. **The only fail-open case** is internal case work during a helpdesk outage: it creates no external effect and needs the same permissions. Approved with the Phase 1 baseline (decision P1-DEC-05).

### Database unavailability

- **Detection signal:** Health check, errors
- **Affected objective:** OBJ-09, OBJ-01
- **Expected degradation:** No writes; no dispatch
- **Fail closed or open, and why:** Closed: nothing can be proven
- **Durable state:** Nothing new acknowledged
- **Customer impact:** Delayed; senders retry
- **Recovery:** Restore service or restore backup
- **Reconciliation:** Reconcile dispatched actions
- **Evidence:** Incident record
- **Verification:** Outage drill

### Authentication provider failure

- **Detection signal:** Sign-in errors
- **Affected objective:** OBJ-13
- **Expected degradation:** No new sessions; existing until expiry
- **Fail closed or open, and why:** Closed: identity unproven
- **Durable state:** None extra
- **Customer impact:** Agents cannot start work
- **Recovery:** Provider recovery; audited break-glass
- **Reconciliation:** Review break-glass use
- **Evidence:** Access log
- **Verification:** Fault injection

### AI provider outage

- **Detection signal:** Error rate, latency
- **Affected objective:** OBJ-04, OBJ-06
- **Expected degradation:** Manual handling
- **Fail closed or open, and why:** Closed for AI steps; humans continue
- **Durable state:** Case queued
- **Customer impact:** Slower replies
- **Recovery:** Approved fallback or wait
- **Reconciliation:** None
- **Evidence:** Failure records
- **Verification:** Fault injection

### Knowledge retrieval outage

- **Detection signal:** Errors, empty results
- **Affected objective:** OBJ-05
- **Expected degradation:** No grounded answers
- **Fail closed or open, and why:** Closed: no ungrounded answer
- **Durable state:** Case queued
- **Customer impact:** Slower
- **Recovery:** Restore index or rebuild
- **Reconciliation:** None
- **Evidence:** Incident
- **Verification:** Fault injection

### External commerce API outage

- **Detection signal:** Errors, breaker open
- **Affected objective:** OBJ-03, OBJ-09
- **Expected degradation:** Facts stale; actions held
- **Fail closed or open, and why:** Closed for actions; reads labelled stale
- **Durable state:** Pending actions persisted
- **Customer impact:** Told status cannot be confirmed
- **Recovery:** Backoff, resume
- **Reconciliation:** Re-read before dispatch
- **Evidence:** Observations
- **Verification:** Simulator

### Support platform outage

- **Detection signal:** Sync errors
- **Affected objective:** OBJ-01, OBJ-13
- **Expected degradation:** Cases continue internally
- **Fail closed or open, and why:** Open for internal case work: no external effect; closed for sends
- **Durable state:** Sync queue
- **Customer impact:** Replies delayed
- **Recovery:** Replay sync
- **Reconciliation:** Compare threads
- **Evidence:** Sync log
- **Verification:** Simulator

### Messaging delay

- **Detection signal:** Queue age
- **Affected objective:** OBJ-01
- **Expected degradation:** Late processing
- **Fail closed or open, and why:** Closed where approvals expired
- **Durable state:** Queue persisted
- **Customer impact:** Delay
- **Recovery:** Drain
- **Reconciliation:** Re-check validity at dispatch
- **Evidence:** Timestamps
- **Verification:** Delay injection

### Duplicate event delivery

- **Detection signal:** Dedup hits
- **Affected objective:** OBJ-09
- **Expected degradation:** None if handled
- **Fail closed or open, and why:** Closed: duplicate ignored
- **Durable state:** Unique key
- **Customer impact:** None
- **Recovery:** Automatic
- **Reconciliation:** None
- **Evidence:** Dedup count
- **Verification:** Redelivery test

### Delayed webhook

- **Detection signal:** Gap between event and receipt, polling
- **Affected objective:** OBJ-10
- **Expected degradation:** Verification waits
- **Fail closed or open, and why:** Closed: stays unverified
- **Durable state:** Pending state
- **Customer impact:** Status shown pending
- **Recovery:** Poll
- **Reconciliation:** Yes
- **Evidence:** Read-back record
- **Verification:** Delay test

### Workflow worker termination

- **Detection signal:** Missed heartbeat
- **Affected objective:** OBJ-09
- **Expected degradation:** Steps resume elsewhere
- **Fail closed or open, and why:** Closed: intent persisted first
- **Durable state:** State and intent
- **Customer impact:** Small delay
- **Recovery:** Restart
- **Reconciliation:** Read provider for in-flight step
- **Evidence:** History
- **Verification:** Kill test

### Queue saturation

- **Detection signal:** Depth, age
- **Affected objective:** OBJ-01
- **Expected degradation:** Back-pressure
- **Fail closed or open, and why:** Closed: refuse rather than drop
- **Durable state:** Accepted items persisted
- **Customer impact:** Senders retry
- **Recovery:** Scale, shed low priority
- **Reconciliation:** None
- **Evidence:** Metrics
- **Verification:** Load test

### Credential expiry

- **Detection signal:** Auth failures
- **Affected objective:** OBJ-09
- **Expected degradation:** Connector disabled
- **Fail closed or open, and why:** Closed
- **Durable state:** Pending actions held
- **Customer impact:** Delay
- **Recovery:** Rotate or re-consent
- **Reconciliation:** Re-read
- **Evidence:** Credential event
- **Verification:** Expiry test

### Authorization service failure

- **Detection signal:** Health check
- **Affected objective:** OBJ-08
- **Expected degradation:** No permissions resolvable
- **Fail closed or open, and why:** Closed: authority unknown
- **Durable state:** Unchanged
- **Customer impact:** Work pauses
- **Recovery:** Restore
- **Reconciliation:** Re-evaluate pending
- **Evidence:** Incident
- **Verification:** Fault injection

### Evidence persistence failure

- **Detection signal:** Write errors
- **Affected objective:** OBJ-11
- **Expected degradation:** Consequential operations stop
- **Fail closed or open, and why:** Closed: no evidence, no action
- **Durable state:** Intent not dispatched
- **Customer impact:** Delay
- **Recovery:** Restore, verify chain
- **Reconciliation:** Yes
- **Evidence:** Incident, chain check
- **Verification:** Store outage test

### Cross-region failure

- **Detection signal:** Region health
- **Affected objective:** OBJ-15
- **Expected degradation:** Not applicable to a single region; full outage if region lost
- **Fail closed or open, and why:** Closed
- **Durable state:** Backups outside region, residency permitting
- **Customer impact:** Outage
- **Recovery:** Restore from backup
- **Reconciliation:** Yes
- **Evidence:** Drill record
- **Verification:** Disaster drill

### Network partition

- **Detection signal:** Timeouts
- **Affected objective:** OBJ-09, OBJ-10
- **Expected degradation:** Outcomes unknown
- **Fail closed or open, and why:** Closed: unknown is not failed
- **Durable state:** Attempt state
- **Customer impact:** Told pending
- **Recovery:** Restore link
- **Reconciliation:** Yes before any retry
- **Evidence:** Attempt records
- **Verification:** Partition test

### Partial external execution

- **Detection signal:** Read-back differs from request
- **Affected objective:** OBJ-10
- **Expected degradation:** Case needs human
- **Fail closed or open, and why:** Closed: no automatic completion
- **Durable state:** Observed state
- **Customer impact:** Told what is confirmed
- **Recovery:** New authorized action or manual
- **Reconciliation:** Yes
- **Evidence:** Both values
- **Verification:** Simulator

### Conflicting external state

- **Detection signal:** Comparison mismatch
- **Affected objective:** OBJ-03, OBJ-10
- **Expected degradation:** Actions on the record blocked
- **Fail closed or open, and why:** Closed
- **Durable state:** Both observations
- **Customer impact:** Delay
- **Recovery:** Source of record wins; human confirms
- **Reconciliation:** Yes
- **Evidence:** Conflict record
- **Verification:** Conflict test
