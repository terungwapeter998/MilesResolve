# Trust Boundaries, Tenant Isolation, AI Containment and Threat Register

| Field | Value |
|---|---|
| Document ID | P2-D34, D35, D36, D40 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | ADR-003, ADR-022, ADR-028 |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverables 34, 35, 36, 40; directive §14, §15, §18. **No control exists; none of this makes the platform secure.** Phase 0 threats T-01 to T-20 remain and are carried into Phase 3 with these.

## 1. Trust boundaries (34)

| ID | Boundary | Crossing | Controls |
|---|---|---|---|
| TB-01 | Browser to API | Client to server | Session, CSRF, per-route permission, validation |
| TB-02 | Provider to webhook intake | External to platform | Signature, replay window, connection binding, size limit |
| TB-03 | API and worker to database | Process to data | Separate roles, forced RLS, per-transaction tenant context |
| TB-04 | Platform to model provider | Data leaves | Redaction, minimization, approved terms, egress allow-list |
| TB-05 | Model output into the platform | Untrusted to trusted code | Schema, registered types, no authority path |
| TB-06 | Documents into retrieval | Untrusted content | Registered sources, scanning, access filter |
| TB-07 | Worker to business systems | Privileged effect | Authorization record, stop check, per-tenant credential |
| TB-08 | Platform staff to tenant data | Platform to tenant | Exceptional access grant, second approver, expiry, record |
| TB-09 | Module to module | Logical only | Dependency rules; not a security boundary at run time |
| TB-10 | Pipeline to production | Build to runtime | Pinned dependencies, scans, short-lived deploy identity |

## 2. Tenant isolation (35)

### Experience interfaces

- **Tenant context source:** Session
- **Validation authority:** Server
- **Propagation:** Cookie-bound session
- **Isolation enforcement:** Server ignores client tenant
- **Failure behavior:** Refuse
- **Evidence:** Security event
- **Adversarial test:** Swap tenant in client

### APIs

- **Tenant context source:** Session membership
- **Validation authority:** Access module
- **Propagation:** Request context
- **Isolation enforcement:** Route guard plus RLS
- **Failure behavior:** Deny
- **Evidence:** Security event
- **Adversarial test:** Foreign ID on every route

### Authentication

- **Tenant context source:** Verified assertion
- **Validation authority:** Access
- **Propagation:** Session
- **Isolation enforcement:** One tenant per session
- **Failure behavior:** No session
- **Evidence:** Sign-in record
- **Adversarial test:** Assertion replay and audience

### Authorization

- **Tenant context source:** Stored membership
- **Validation authority:** Access and Decision
- **Propagation:** Typed context
- **Isolation enforcement:** Permission scoped to tenant
- **Failure behavior:** Deny
- **Evidence:** Decision entry
- **Adversarial test:** Matrix tests

### Database access

- **Tenant context source:** Request or job context
- **Validation authority:** Database
- **Propagation:** Transaction-local setting
- **Isolation enforcement:** Forced RLS, composite keys
- **Failure behavior:** No setting returns nothing
- **Evidence:** Query errors
- **Adversarial test:** Two-tenant suite; pooled connection reuse

### Background workers

- **Tenant context source:** Job record
- **Validation authority:** Worker
- **Propagation:** Set per task, cleared after
- **Isolation enforcement:** RLS
- **Failure behavior:** Fail task
- **Evidence:** Job trace
- **Adversarial test:** Task with foreign ID

### Event messages

- **Tenant context source:** Envelope from producer row
- **Validation authority:** Dispatcher
- **Propagation:** Envelope
- **Isolation enforcement:** Consumer sets context from envelope; checks referenced records
- **Failure behavior:** Park
- **Evidence:** Parked alert
- **Adversarial test:** Forged tenant in payload

### AI prompts and context

- **Tenant context source:** Case tenant
- **Validation authority:** Resolution
- **Propagation:** Context builder
- **Isolation enforcement:** Only tenant-scoped queries supply context
- **Failure behavior:** No context
- **Evidence:** Invocation record
- **Adversarial test:** Injection asking for other data

### Knowledge retrieval

- **Tenant context source:** Caller context
- **Validation authority:** Knowledge
- **Propagation:** Query parameter
- **Isolation enforcement:** Filter in query before ranking
- **Failure behavior:** Empty
- **Evidence:** Retrieval record
- **Adversarial test:** Cross-tenant query

### Vector search

- **Tenant context source:** Same
- **Validation authority:** Knowledge
- **Propagation:** Same
- **Isolation enforcement:** RLS plus tenant filter; exact search first
- **Failure behavior:** Empty
- **Evidence:** Same
- **Adversarial test:** Nearest-neighbour leakage

### Integrations

- **Tenant context source:** Connection record
- **Validation authority:** Integration
- **Propagation:** Credential selection
- **Isolation enforcement:** One connection one tenant
- **Failure behavior:** Refuse
- **Evidence:** Attempt entry
- **Adversarial test:** Webhook for wrong shop

### Caches

- **Tenant context source:** Caller context
- **Validation authority:** Owning module
- **Propagation:** Key prefix
- **Isolation enforcement:** Tenant in every key
- **Failure behavior:** Miss
- **Evidence:** Key lint
- **Adversarial test:** Same ID in two tenants

### Analytics

- **Tenant context source:** Projection row
- **Validation authority:** Insight
- **Propagation:** Query context
- **Isolation enforcement:** RLS on projections
- **Failure behavior:** Empty
- **Evidence:** Query log
- **Adversarial test:** Aggregate over foreign tenant

### Exports

- **Tenant context source:** Request context
- **Validation authority:** Insight and Evidence
- **Propagation:** Job record
- **Isolation enforcement:** Job runs under tenant context; signed link
- **Failure behavior:** Fail job
- **Evidence:** Export record
- **Adversarial test:** Reuse link from other tenant

### Operational support

- **Tenant context source:** Access grant
- **Validation authority:** Governance
- **Propagation:** Grant in context
- **Isolation enforcement:** Time-limited, two persons
- **Failure behavior:** Deny
- **Evidence:** Grant and access entries
- **Adversarial test:** Expired grant use

### Planes of control

| Plane | Scope |
|---|---|
| Platform control plane | Tenant existence, state, plans, platform floors; no business data |
| Tenant control plane | One tenant's users, connections, policies, knowledge |
| Tenant data plane | Its interactions, customers, cases, actions, evidence |
| Tenant operational activity | Work by its staff and workflows |
| Platform support access | Exceptional, granted, logged; never approval authority |

### Isolation options

| Option | Isolation | Migration | Operations | Cost | Main risk |
|---|---|---|---|---|---|
| Shared tables with forced RLS | Logical, enforced by database | One migration | Low | Low per tenant | Policy or role mistake exposes all; noisy neighbour |
| Schema per tenant | Stronger namespace | Migrations multiply by tenants | Medium | Medium | Drift; catalogue growth; search path errors |
| Database per tenant | Strongest | Migrations and pools multiply | High | High | Fleet operation; cross-tenant control plane still shared |

**Proposed:** shared tables with forced RLS (ADR-003). Chosen for one migration path and testable enforcement, not only simplicity; database-per-tenant remains the answer for a tenant with a contractual or residency requirement. **Moving a tenant:** freeze intake and dispatch, drain or reconcile open intents, copy rows by tenant key including the whole ledger chain and its checkpoints, move keys and credentials, verify chain and counts, switch routing, keep the source read-only until accepted.

## 3. AI containment (36)

| Element | Boundary |
|---|---|
| Model gateway | Only module with provider access; registry, budgets, schema validation |
| Provider adapters | Behind one typed port; no provider types outside |
| Model registry and prompts | Versioned; promotion only after evaluation |
| Structured output | Reject on schema failure; no repair by guessing |
| Retrieval and context construction | Tenant and permission filtered; sources recorded; minimized |
| Tool registration and authorization | Registry only; read-only initially; runner binds tenant and principal |
| Agent orchestration | Bounded steps, time, cost; no credentials; output is a proposal |
| Agent memory | Governed tenant data with retention; no cross-case memory without a decision |
| Evaluation | Datasets and thresholds before release |
| Cost and usage | Per tenant budget; usage events to metering |
| Sensitive data | Redaction before egress; card and credential patterns removed at intake |
| Fallback | Approved alternate model or human; never a weaker rule |

**Untrusted:** model outputs, retrieved documents until authorized, customer messages, tool arguments, provider responses. **Governed data:** agent memory. **AI must not** modify authoritative data outside approved interfaces, grant permissions, override policy, approve its own actions, bypass approval, hold credentials, read other tenants, alter evidence or declare an outcome verified.

### Retrieval security

| Concern | Rule |
|---|---|
| Tenant scope | Retrieval query always carries tenant and access filter |
| Access control | Document access rule evaluated in the query |
| Provenance | Source, document, version and time returned with each passage |
| Versioning | Only published versions; answers record versions used |
| Freshness | Effective and expiry dates enforced at query time |
| Revocation | Withdrawal takes effect at query time, before re-indexing |
| Poisoning | Registered sources, review before publish, anomaly checks; residual risk remains |
| Deletion | Propagates to chunks, embeddings and caches with confirmation |
| Auditability | Retrieval record per answer |
## 4. Architectural threat register (40)

### TH-01 Tenant substitution

- **Threat actor:** Tenant user
- **Asset:** Other tenants' data
- **Entry point:** API parameters
- **Trust boundary:** TB-01
- **Attack path:** Change ID or tenant field
- **Preconditions:** Valid account
- **Impact:** Critical
- **Likelihood (judgement):** Likely to be tried
- **Existing controls:** None
- **Proposed controls:** Server-derived tenant, RLS
- **Residual risk:** Policy mistake
- **Verification method:** Two-tenant suite
- **Phase 3 work:** Isolation tests

### TH-02 Forged or misattributed webhook

- **Threat actor:** External
- **Asset:** Case and action state
- **Entry point:** Webhook
- **Trust boundary:** TB-02
- **Attack path:** Send a body naming another store
- **Preconditions:** Endpoint known
- **Impact:** High
- **Likelihood (judgement):** Likely
- **Existing controls:** None
- **Proposed controls:** Raw-body signature, connection binding, read-back before trust
- **Residual risk:** If the signing secret is shared across stores, signature does not prove which store (verify)
- **Verification method:** Forgery and wrong-store tests
- **Phase 3 work:** Webhook design

### TH-03 Replay

- **Threat actor:** External
- **Asset:** Duplicate effects
- **Entry point:** Webhook or API
- **Trust boundary:** TB-02
- **Attack path:** Resend captured request
- **Preconditions:** Capture
- **Impact:** High
- **Likelihood (judgement):** Possible
- **Existing controls:** None
- **Proposed controls:** Message ID uniqueness, timestamp window, idempotency
- **Residual risk:** Providers without timestamps
- **Verification method:** Replay tests
- **Phase 3 work:** Replay rules

### TH-04 Stolen session or assertion

- **Threat actor:** External
- **Asset:** Staff powers
- **Entry point:** Sign-in
- **Trust boundary:** TB-01
- **Attack path:** Phish or steal cookie
- **Preconditions:** Victim
- **Impact:** Critical
- **Likelihood (judgement):** Likely
- **Existing controls:** None
- **Proposed controls:** Multi-factor for approvers, short sessions, re-authentication for approval
- **Residual risk:** Phishable factors
- **Verification method:** Session tests
- **Phase 3 work:** Authentication design

### TH-05 Privileged insider

- **Threat actor:** Platform staff
- **Asset:** Tenant data, evidence
- **Entry point:** Admin tools or database
- **Trust boundary:** TB-08
- **Attack path:** Query directly with cloud or database admin rights
- **Preconditions:** Staff access
- **Impact:** Critical
- **Likelihood (judgement):** Unlikely
- **Existing controls:** None
- **Proposed controls:** Grants, two persons, separated cloud roles, external ledger checkpoints
- **Residual risk:** Database superuser bypasses RLS
- **Verification method:** Access review
- **Phase 3 work:** Privileged access design

### TH-06 Service identity abuse

- **Threat actor:** Attacker in one process
- **Asset:** Credentials
- **Entry point:** Compromised dependency
- **Trust boundary:** TB-07
- **Attack path:** Use worker credentials
- **Preconditions:** Code execution
- **Impact:** Critical
- **Likelihood (judgement):** Possible
- **Existing controls:** None
- **Proposed controls:** Per-process roles, scoped provider tokens, egress list
- **Residual risk:** One worker holds many tenants' credentials
- **Verification method:** Permission review
- **Phase 3 work:** Secrets design

### TH-07 Secret leakage

- **Threat actor:** External or insider
- **Asset:** Provider credentials
- **Entry point:** Logs, source, errors
- **Trust boundary:** TB-03
- **Attack path:** Read leaked value
- **Preconditions:** Exposure
- **Impact:** Critical
- **Likelihood (judgement):** Possible
- **Existing controls:** No secrets exist yet
- **Proposed controls:** Secret store, scanning, redaction
- **Residual risk:** Memory disclosure
- **Verification method:** Secret scans
- **Phase 3 work:** Secrets design

### TH-08 API abuse

- **Threat actor:** Tenant or bot
- **Asset:** Availability, cost
- **Entry point:** Public API
- **Trust boundary:** TB-01
- **Attack path:** Flood or enumerate
- **Preconditions:** Access
- **Impact:** Medium
- **Likelihood (judgement):** Likely
- **Existing controls:** None
- **Proposed controls:** Rate limits, quotas, opaque IDs
- **Residual risk:** Distributed low-rate abuse
- **Verification method:** Load and limit tests
- **Phase 3 work:** Abuse limits

### TH-09 Prompt injection

- **Threat actor:** Customer or document author
- **Asset:** Money, data
- **Entry point:** Message or passage
- **Trust boundary:** TB-05
- **Attack path:** Instruct the model to act or disclose
- **Preconditions:** AI enabled
- **Impact:** High
- **Likelihood (judgement):** Very likely
- **Existing controls:** None
- **Proposed controls:** No authority path, permission-bound read tools, facts re-read, approval shows source facts
- **Residual risk:** Persuasive text can mislead an approver; disclosure within the principal's own access
- **Verification method:** Red team
- **Phase 3 work:** Injection test set

### TH-10 Retrieval poisoning

- **Threat actor:** Tenant insider or source
- **Asset:** Answers
- **Entry point:** Knowledge ingestion
- **Trust boundary:** TB-06
- **Attack path:** Plant false policy text
- **Preconditions:** Publish rights or compromised source
- **Impact:** High
- **Likelihood (judgement):** Possible
- **Existing controls:** None
- **Proposed controls:** Review to publish, provenance, policy rules separate from documents
- **Residual risk:** Plausible false content
- **Verification method:** Poisoning tests
- **Phase 3 work:** Ingestion controls

### TH-11 Tool abuse

- **Threat actor:** Injected agent
- **Asset:** Data
- **Entry point:** Tool call
- **Trust boundary:** TB-05
- **Attack path:** Widen arguments
- **Preconditions:** Tool available
- **Impact:** High
- **Likelihood (judgement):** Likely
- **Existing controls:** None
- **Proposed controls:** Argument schema, runner-bound tenant, step caps
- **Residual risk:** Legitimate tool used wastefully
- **Verification method:** Refused-call tests
- **Phase 3 work:** Tool contract

### TH-12 Cross-tenant inference

- **Threat actor:** Tenant
- **Asset:** Other tenants' facts
- **Entry point:** Shared models, caches, timing, analytics
- **Trust boundary:** TB-04
- **Attack path:** Probe shared state
- **Preconditions:** Shared component
- **Impact:** High
- **Likelihood (judgement):** Unlikely
- **Existing controls:** None
- **Proposed controls:** No training on tenant data without permission, tenant keys, no cross-tenant aggregates
- **Residual risk:** Provider-side caching unknown
- **Verification method:** Review and probes
- **Phase 3 work:** Provider terms

### TH-13 Data exfiltration

- **Threat actor:** Attacker or insider
- **Asset:** Personal data
- **Entry point:** Export, egress, model calls
- **Trust boundary:** TB-04
- **Attack path:** Bulk export or redirect
- **Preconditions:** Access
- **Impact:** Critical
- **Likelihood (judgement):** Possible
- **Existing controls:** None
- **Proposed controls:** Export permission, volume alerts, egress list
- **Residual risk:** Slow extraction by valid user
- **Verification method:** Export tests
- **Phase 3 work:** Detection rules

### TH-14 Cache leakage

- **Threat actor:** Tenant
- **Asset:** Data
- **Entry point:** Cache
- **Trust boundary:** TB-03
- **Attack path:** Key collision
- **Preconditions:** Cache added
- **Impact:** High
- **Likelihood (judgement):** Unlikely
- **Existing controls:** No cache exists
- **Proposed controls:** Tenant key prefix, lint
- **Residual risk:** Human error
- **Verification method:** Cache tests
- **Phase 3 work:** Cache rule

### TH-15 Event spoofing

- **Threat actor:** Code with database access
- **Asset:** State
- **Entry point:** Outbox
- **Trust boundary:** TB-09
- **Attack path:** Insert a false event
- **Preconditions:** Code execution
- **Impact:** High
- **Likelihood (judgement):** Unlikely
- **Existing controls:** None
- **Proposed controls:** Module-owned writes, consumers re-read authoritative state
- **Residual risk:** Shared database role within a process
- **Verification method:** Consumer tests
- **Phase 3 work:** Event trust review

### TH-16 Workflow manipulation

- **Threat actor:** Insider
- **Asset:** Skipped checks
- **Entry point:** Engine or instance rows
- **Trust boundary:** TB-09
- **Attack path:** Edit instance state
- **Preconditions:** Access
- **Impact:** High
- **Likelihood (judgement):** Unlikely
- **Existing controls:** None
- **Proposed controls:** Gateway independently checks authorization; verification not set by workflow
- **Residual risk:** Delayed or suppressed steps
- **Verification method:** Tamper tests
- **Phase 3 work:** Workflow hardening

### TH-17 Evidence tampering

- **Threat actor:** Insider
- **Asset:** Audit integrity
- **Entry point:** Ledger
- **Trust boundary:** TB-03
- **Attack path:** Alter or truncate chain
- **Preconditions:** Elevated access
- **Impact:** Critical
- **Likelihood (judgement):** Unlikely
- **Existing controls:** None
- **Proposed controls:** Insert-only, hash chain, checkpoints outside the database
- **Residual risk:** Tampering before first checkpoint
- **Verification method:** Verifier tests
- **Phase 3 work:** Checkpoint design

### TH-18 Supply chain

- **Threat actor:** External
- **Asset:** Everything
- **Entry point:** Dependencies, build
- **Trust boundary:** TB-10
- **Attack path:** Malicious package or action
- **Preconditions:** Adoption
- **Impact:** Critical
- **Likelihood (judgement):** Possible
- **Existing controls:** No dependencies yet
- **Proposed controls:** Lockfiles, admission review, scans, provenance
- **Residual risk:** Unknown vulnerabilities
- **Verification method:** Pipeline gate
- **Phase 3 work:** CI hardening

### TH-19 Server-side request forgery

- **Threat actor:** Tenant admin
- **Asset:** Internal services
- **Entry point:** Connector URLs, ingestion URLs
- **Trust boundary:** TB-07
- **Attack path:** Point a URL at internal address
- **Preconditions:** Configurable URL
- **Impact:** High
- **Likelihood (judgement):** Likely
- **Existing controls:** None
- **Proposed controls:** Destination allow-list, resolve and pin addresses
- **Residual risk:** Provider redirects
- **Verification method:** SSRF tests
- **Phase 3 work:** Egress design
