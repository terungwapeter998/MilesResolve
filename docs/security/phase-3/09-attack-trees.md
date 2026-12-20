# Attack Trees

| Field | Value |
|---|---|
| Document ID | P3-D09 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

All 18 required by §17.2. Branches are alternatives (OR) unless marked AND. "Control" is designed, not built, unless marked tested.

### AT-01 Objective: Cross-tenant data extraction

- **Required access:** Any tenant account
- **Attack paths:** (a) missing tenant filter; (b) injected SQL sets context; (c) view or function bypass; (d) export or signed link reuse
- **Component:** Data layer
- **Existing controls:** RLS (tested on reference)
- **Control gaps:** (b) not stopped by RLS
- **Impact:** Mass disclosure
- **Detection:** Refused-row errors, unusual volume
- **Mitigations:** ADR-030, parameterization, catalogue checks
- **Verification:** SV-01, SV-02
- **Residual risk:** High until ADR-030

### AT-02 Objective: Tenant identity spoofing

- **Required access:** Network access
- **Attack paths:** (a) tenant ID in request; (b) forged token claim; (c) forged job envelope
- **Component:** Context builder
- **Existing controls:** Tenant from stored membership
- **Control gaps:** Envelope integrity relies on database
- **Impact:** Acts as other tenant
- **Detection:** Membership mismatch events
- **Mitigations:** Ignore client tenant; verify referenced records
- **Verification:** Substitution tests
- **Residual risk:** Low

### AT-03 Objective: Privilege escalation

- **Required access:** Tenant user
- **Attack paths:** (a) edit own role; (b) mass assignment of role field; (c) invite to higher role; (d) stale permission after revocation
- **Component:** Access module
- **Existing controls:** Deny by default
- **Control gaps:** No self-grant rule tests yet
- **Impact:** Unauthorized refunds
- **Detection:** Role change events
- **Mitigations:** No self-grant; recheck at dispatch
- **Verification:** Matrix tests
- **Residual risk:** Medium

### AT-04 Objective: Unauthorized platform administrator access

- **Required access:** Stolen operator credential AND no MFA
- **Attack paths:** (a) phishing; (b) token theft; (c) infrastructure console
- **Component:** Operator path
- **Existing controls:** MFA required (MRS-SEC-012)
- **Control gaps:** One person holds everything
- **Impact:** Total compromise
- **Detection:** Sign-in alerts
- **Mitigations:** Phishing-resistant MFA, second person
- **Verification:** Access review
- **Residual risk:** High, accepted until pilot

### AT-05 Objective: Database isolation bypass

- **Required access:** Query execution
- **Attack paths:** (a) superuser or BYPASSRLS; (b) owner without FORCE; (c) definer function; (d) session-level SET on pooled connection; (e) table without tenant_id
- **Component:** PostgreSQL roles
- **Existing controls:** Reference checks (tested)
- **Control gaps:** Product schema does not exist; pooler untested
- **Impact:** All tenants
- **Detection:** Catalogue check failures
- **Mitigations:** Checks in CI; SET LOCAL only
- **Verification:** SV-02
- **Residual risk:** Medium

### AT-06 Objective: Background job tenant substitution

- **Required access:** Write to job or outbox row
- **Attack paths:** (a) forged tenant in payload; (b) context left from previous task
- **Component:** Worker
- **Existing controls:** Context from envelope, cleared per task
- **Control gaps:** No worker exists
- **Impact:** Effect in wrong tenant
- **Detection:** Parked messages
- **Mitigations:** Verify referenced record belongs to tenant; transaction-local context
- **Verification:** Substitution and reuse tests
- **Residual risk:** Medium

### AT-07 Objective: Cross-tenant AI context leakage

- **Required access:** Tenant user
- **Attack paths:** (a) injection asks for other data; (b) shared response cache; (c) shared memory or index
- **Component:** Context builder
- **Existing controls:** Only tenant-scoped queries supply context
- **Control gaps:** Unbuilt
- **Impact:** Disclosure
- **Detection:** Canary strings
- **Mitigations:** No cross-tenant cache or memory; canaries
- **Verification:** Canary tests
- **Residual risk:** Medium

### AT-08 Objective: Retrieval poisoning

- **Required access:** Ability to add content
- **Attack paths:** (a) malicious upload; (b) compromised source page; (c) crafted ticket text
- **Component:** Knowledge
- **Existing controls:** Registered sources and review
- **Control gaps:** Injection cannot be fully detected
- **Impact:** Wrong proposals, approver misled
- **Detection:** Source change alerts
- **Mitigations:** Content is data; decisions use trusted facts
- **Verification:** Poisoning corpus
- **Residual risk:** Medium

### AT-09 Objective: Unauthorized AI tool execution

- **Required access:** Influence over model input
- **Attack paths:** (a) unregistered tool; (b) crafted arguments; (c) loop
- **Component:** Tool contracts
- **Existing controls:** No write path from model (INV-003)
- **Control gaps:** Unbuilt
- **Impact:** Unwanted action
- **Detection:** Rejected proposal counter
- **Mitigations:** Validate arguments, iteration and cost caps
- **Verification:** Tool abuse tests
- **Residual risk:** Low

### AT-10 Objective: Integration credential theft

- **Required access:** Code execution or log access
- **Attack paths:** (a) logs; (b) database dump; (c) API process compromise
- **Component:** Credential store
- **Existing controls:** Write credentials only in worker
- **Control gaps:** No store chosen
- **Impact:** Fraud on tenant store
- **Detection:** Use from new place
- **Mitigations:** Secret store, rotation, no logging
- **Verification:** Log scan, access test
- **Residual risk:** Medium

### AT-11 Objective: Webhook forgery and replay

- **Required access:** Knows endpoint
- **Attack paths:** (a) no signature check; (b) secret leak; (c) replay
- **Component:** Intake
- **Existing controls:** Signature, window, event ID
- **Control gaps:** Provider formats unverified
- **Impact:** False order facts
- **Detection:** Signature failures
- **Mitigations:** Read back before acting on money
- **Verification:** Forgery, replay
- **Residual risk:** Low

### AT-12 Objective: Data exfiltration

- **Required access:** Authorized or stolen account
- **Attack paths:** (a) bulk export; (b) paging scrape; (c) model or egress channel
- **Component:** Export, API
- **Existing controls:** Export permission and record
- **Control gaps:** No volume limits defined yet
- **Impact:** Disclosure
- **Detection:** Volume alerts
- **Mitigations:** Limits, egress allow-list
- **Verification:** Export tests
- **Residual risk:** Medium

### AT-13 Objective: Session or token compromise

- **Required access:** Victim browser or network
- **Attack paths:** (a) XSS; (b) fixation; (c) CSRF; (d) stolen refresh token
- **Component:** Identity
- **Existing controls:** Cookie sessions (design)
- **Control gaps:** Provider unchosen
- **Impact:** Account takeover
- **Detection:** Concurrent use
- **Mitigations:** HttpOnly, rotation, revocation
- **Verification:** Session tests
- **Residual risk:** Medium

### AT-14 Objective: Supply chain compromise

- **Required access:** Any upstream or CI access
- **Attack paths:** (a) dependency; (b) action tag moved; (c) workflow edit; (d) developer tooling and agents
- **Component:** Pipeline
- **Existing controls:** Actions pinned by commit (workflow)
- **Control gaps:** No dependency policy running; branch unprotected
- **Impact:** Full compromise
- **Detection:** Diff review
- **Mitigations:** Protect main, pin, lockfiles, scan
- **Verification:** Not testable yet
- **Residual risk:** High

### AT-15 Objective: Audit evidence tampering

- **Required access:** Database admin
- **Attack paths:** (a) update or delete; (b) rewrite chain; (c) restore older copy
- **Component:** Ledger
- **Existing controls:** No update or delete grant (tested on reference)
- **Control gaps:** Admin can rewrite without external anchor
- **Impact:** Proof lost
- **Detection:** Verifier mismatch
- **Mitigations:** Anchor chain head outside database
- **Verification:** Chain tests
- **Residual risk:** Medium

### AT-16 Objective: Workflow authorization bypass

- **Required access:** Ability to start or resume work
- **Attack paths:** (a) stale approval; (b) changed amount after approval; (c) direct step invocation
- **Component:** Execution
- **Existing controls:** Recheck at dispatch (MRS-DEC-006)
- **Control gaps:** Unbuilt
- **Impact:** Unauthorized money movement
- **Detection:** Mismatch events
- **Mitigations:** Bind approval to values and policy version
- **Verification:** Change-after-approval test
- **Residual risk:** Low

### AT-17 Objective: Tenant suspension bypass

- **Required access:** Suspended tenant or its tokens
- **Attack paths:** (a) live session; (b) queued job; (c) webhook; (d) stored credential
- **Component:** Lifecycle
- **Existing controls:** Block access and effects incl. queued (MRS-TEN-003)
- **Control gaps:** Unbuilt
- **Impact:** Abuse continues
- **Detection:** Activity after suspension
- **Mitigations:** Check state at dispatch and intake
- **Verification:** Suspension suite
- **Residual risk:** Medium

### AT-18 Objective: Cache-based leakage

- **Required access:** Tenant user
- **Attack paths:** (a) key without tenant; (b) shared HTTP cache; (c) cached permission
- **Component:** Caches
- **Existing controls:** Tenant in every key
- **Control gaps:** No cache chosen
- **Impact:** Disclosure or stale authority
- **Detection:** Key lint
- **Mitigations:** No shared caching of tenant responses; short expiry
- **Verification:** Same-ID test
- **Residual risk:** Low
