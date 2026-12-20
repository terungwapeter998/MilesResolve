# Security Forensic Assessment

| Field | Value |
|---|---|
| Document ID | P3-D01 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

Deliverable 1; directive §4. **Read-only investigation performed before any change**, at commit 23a9688 on 2026-12-20.

## Scope inspected

Every tracked file (Markdown only), 183 blobs across history, git identities and signatures, local tool availability and listening ports. **Absent:** backend, frontend, APIs, database schema, migrations, workers, AI components, integrations, containers, infrastructure code, CI, dependencies, secrets management and tests. So §4.2 to §4.7 have **no implementation to trace**. **Not inspected:** GitHub settings (not signed in), cloud accounts (none known), the owner's machine beyond the port observation.

## Secret scan

`scan.py` with 11 patterns and a seeded self-test over all history: **0 findings**. Pattern scanning misses unfamiliar formats; it is not proof of absence.

## Severity method

Likelihood 1 to 4 times impact 1 to 4. 12 or more Critical, 6 to 11 High, 4 to 5 Medium, 2 to 3 Low, else Informational. Judgement-based; design findings are scored as if the flaw were built. Limitation: one assessor, no runtime system.

## Findings

### SEC-F01 Supply chain: main branch integrity

- **Severity (likelihood x impact):** Unknown (not scored)
- **Affected component:** GitHub repository
- **Exact repository evidence:** gh CLI not authenticated; API not readable
- **Relevant code paths:** None
- **Attack preconditions:** Write access to the repository
- **Exploitability:** Unknown
- **Business impact:** Design documents could be altered or removed
- **Tenant impact:** None yet
- **Data impact:** Source documents
- **Existing controls:** Private repository (owner statement)
- **Control weaknesses:** Branch protection, rulesets, collaborators, 2FA and GitHub secret scanning not inspectable
- **Recommended treatment:** Owner runs gh auth login, then inspect; require protection on main
- **Verification method:** API read
- **Status at assessment:** Open
- **Classification:** UNKNOWN

### SEC-F02 Supply chain: commit authenticity

- **Severity (likelihood x impact):** Medium (2x2)
- **Affected component:** Git history
- **Exact repository evidence:** git log signature status: 9 unsigned, 1 unverifiable
- **Relevant code paths:** None
- **Attack preconditions:** Push access or a forged author field
- **Exploitability:** Easy to forge authorship without signing
- **Business impact:** Approval records cite commit hashes; authorship is not proven
- **Tenant impact:** None
- **Data impact:** Integrity of governance records
- **Existing controls:** Hash chain of git history
- **Control weaknesses:** No signatures
- **Recommended treatment:** Sign commits and tags; require signed commits on main
- **Verification method:** git log signature check
- **Status at assessment:** Open
- **Classification:** VERIFIED

### SEC-F03 Secrets: no preventive control

- **Severity (likelihood x impact):** High (2x3)
- **Affected component:** Repository
- **Exact repository evidence:** No .gitignore, no scanner, no workflow among tracked files
- **Relevant code paths:** None
- **Attack preconditions:** A developer commits a credential
- **Exploitability:** Likely once code and local env files exist
- **Business impact:** Credential theft
- **Tenant impact:** Every tenant once integrations exist
- **Data impact:** Credentials
- **Existing controls:** None; history currently clean
- **Control weaknesses:** Nothing stops or detects a commit
- **Recommended treatment:** Ignore rules, history scanner, CI job
- **Verification method:** Seeded-secret self-test; history scan
- **Status at assessment:** Open
- **Classification:** VERIFIED

### SEC-F04 Governance: no vulnerability reporting route

- **Severity (likelihood x impact):** Low (1x2)
- **Affected component:** Repository
- **Exact repository evidence:** No SECURITY.md
- **Relevant code paths:** None
- **Attack preconditions:** External party finds an issue
- **Exploitability:** Not exploitable
- **Business impact:** Slow response
- **Tenant impact:** None
- **Data impact:** None
- **Existing controls:** None
- **Control weaknesses:** No contact or process
- **Recommended treatment:** Add SECURITY.md
- **Verification method:** Inspection
- **Status at assessment:** Open
- **Classification:** VERIFIED

### SEC-F05 Developer workstation: database exposure

- **Severity (likelihood x impact):** Low (1x2)
- **Affected component:** Local PostgreSQL 16 service
- **Exact repository evidence:** netstat: listening on 0.0.0.0:5432 and [::]:5432
- **Relevant code paths:** None
- **Attack preconditions:** Same network and firewall permits and weak credentials
- **Exploitability:** Unverified: firewall and pg_hba not inspected
- **Business impact:** Possible exposure of local data
- **Tenant impact:** None
- **Data impact:** Whatever the local database holds
- **Existing controls:** Unknown
- **Control weaknesses:** Listens on all interfaces
- **Recommended treatment:** Owner sets listen_addresses to localhost or confirms the firewall; not changed by this work
- **Verification method:** netstat after change
- **Status at assessment:** Open, owner action
- **Classification:** OBSERVED

### SEC-F06 Privileged access: single administrator

- **Severity (likelihood x impact):** High (2x4)
- **Affected component:** GitHub account and future infrastructure
- **Exact repository evidence:** Phase 2 adversarial Q18; risk acceptance record
- **Relevant code paths:** None
- **Attack preconditions:** Compromise or error of the one account
- **Exploitability:** Account takeover gives everything
- **Business impact:** Total
- **Tenant impact:** All tenants in future
- **Data impact:** All
- **Existing controls:** Owner acceptance until the pilot
- **Control weaknesses:** No second person
- **Recommended treatment:** Second trusted person before pilot; phishing-resistant MFA now
- **Verification method:** Access review
- **Status at assessment:** Accepted until pilot (P2-RISK-03)
- **Classification:** APPROVED acceptance

### SEC-F07 Design: database tenant context is settable by the application role

- **Severity (likelihood x impact):** High (2x4)
- **Affected component:** ADR-003 design
- **Exact repository evidence:** docs/phase-2/12-security.md tenant isolation; RLS reads a session setting
- **Relevant code paths:** Not yet built
- **Attack preconditions:** SQL injection or hostile code in the application process
- **Exploitability:** Feasible for any RLS design using a plain setting
- **Business impact:** Cross-tenant disclosure
- **Tenant impact:** Any tenant
- **Data impact:** All tenant data
- **Existing controls:** RLS planned
- **Control weaknesses:** RLS stops missing predicates, not injected SQL
- **Recommended treatment:** Parameterized queries only; decide ADR-030 on tamper-evident context
- **Verification method:** Adversarial database test
- **Status at assessment:** Open
- **Classification:** INFERRED, to be verified

### SEC-F08 Design: views, definer functions and materialized views bypass RLS

- **Severity (likelihood x impact):** Critical (3x4)
- **Affected component:** ADR-003 and fitness function FF-07
- **Exact repository evidence:** FF-07 checks tables only
- **Relevant code paths:** Not yet built
- **Attack preconditions:** A developer adds a reporting view
- **Exploitability:** Common mistake
- **Business impact:** Cross-tenant disclosure
- **Tenant impact:** All tenants
- **Data impact:** All tenant data
- **Existing controls:** None specified
- **Control weaknesses:** No rule covers views or functions
- **Recommended treatment:** Require security_invoker views; ban definer functions without review; no materialized views of tenant data
- **Verification method:** Adversarial database test and catalogue check
- **Status at assessment:** Open
- **Classification:** INFERRED, to be verified

### SEC-F09 Design: constraints are checked without RLS

- **Severity (likelihood x impact):** High (3x2)
- **Affected component:** Phase 2 database rules
- **Exact repository evidence:** docs/phase-2/10-data.md rule 2 requires tenant_id in keys
- **Relevant code paths:** Not yet built
- **Attack preconditions:** A key omits tenant_id
- **Exploitability:** Easy to get wrong
- **Business impact:** Existence of another tenant's values revealed; cross-tenant references
- **Tenant impact:** Any tenant
- **Data impact:** Identifiers
- **Existing controls:** Rule stated
- **Control weaknesses:** Nothing checks it yet
- **Recommended treatment:** Catalogue check: every unique and foreign key includes tenant_id
- **Verification method:** Database test
- **Status at assessment:** Open
- **Classification:** INFERRED, to be verified

### SEC-F10 Design: no rule for TRUNCATE and ownership

- **Severity (likelihood x impact):** High (2x3)
- **Affected component:** Phase 2 design
- **Exact repository evidence:** No mention of TRUNCATE privilege
- **Relevant code paths:** Not yet built
- **Attack preconditions:** Over-granted application role
- **Exploitability:** Needs a grant mistake
- **Business impact:** Data destruction across tenants
- **Tenant impact:** All tenants
- **Data impact:** All
- **Existing controls:** Non-owner role planned
- **Control weaknesses:** TRUNCATE ignores RLS
- **Recommended treatment:** Grant only needed verbs; catalogue check
- **Verification method:** Database test
- **Status at assessment:** Open
- **Classification:** INFERRED, to be verified

### SEC-F11 Identity: nothing exists

- **Severity (likelihood x impact):** High (2x3)
- **Affected component:** Authentication and authorization
- **Exact repository evidence:** No source files
- **Relevant code paths:** None
- **Attack preconditions:** Building before design is approved
- **Exploitability:** Not exploitable today
- **Business impact:** Blocks tenant features
- **Tenant impact:** None today
- **Data impact:** None today
- **Existing controls:** Requirements and design only
- **Control weaknesses:** No implementation
- **Recommended treatment:** Program II Phase 6
- **Verification method:** Permission matrix tests
- **Status at assessment:** Open
- **Classification:** VERIFIED

### SEC-F12 Privacy: jurisdictions unknown

- **Severity (likelihood x impact):** High (2x4)
- **Affected component:** Data governance
- **Exact repository evidence:** OD-09 open
- **Relevant code paths:** None
- **Attack preconditions:** Processing real data
- **Exploitability:** Not exploitable
- **Business impact:** Legal exposure
- **Tenant impact:** All customers
- **Data impact:** Personal data
- **Existing controls:** Rule: no real personal data yet
- **Control weaknesses:** No legal analysis
- **Recommended treatment:** Owner states jurisdictions; legal review
- **Verification method:** Signed determination
- **Status at assessment:** Open
- **Classification:** VERIFIED


## Update after verification (same day, after the assessment above)

| Finding | Now | Evidence | What remains |
|---|---|---|---|
| SEC-F01 | Unchanged: UNKNOWN | gh not signed in | Owner signs in |
| SEC-F03 | Treatment written, not yet active | security/tools/scan_secrets.py, .gitignore, .github/workflows/security.yml; local scans 0 findings | Commit, push, first CI run, required check |
| SEC-F04 | Treated, not yet committed | SECURITY.md | Commit |
| SEC-F07 | Reproduced on reference schema: VERIFIED | Hazard "application role can choose any tenant" | ADR-030 decision |
| SEC-F08 | Reproduced; guard VERIFIED on reference schema | Three bypass hazards and the catalogue check | Run the check on the product schema |
| SEC-F09 | Reproduced; guard VERIFIED on reference schema | Unique index and foreign key hazards | Same |
| SEC-F10 | Guard VERIFIED on reference schema | TRUNCATE refused for the application role | Same |

Two further findings came from testing the checks themselves:

| Finding | Severity | Evidence | Treatment |
|---|---|---|---|
| SEC-F13: first catalogue checks missed a table without tenant_id, a permissive policy and an over-granted role | High (2x3) | Gap found by review of the checks | Three checks added, each with a hazard case that proves it fires. VERIFIED |
| SEC-F14: Phase 2 does not specify what the outbox dispatcher, which must read all tenants, may read | Medium (2x3) | docs/phase-2/12-security.md | Column-limited role proven on the reference schema; design rule in 15. PROPOSED |
