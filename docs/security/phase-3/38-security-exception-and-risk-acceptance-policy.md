# Security Exception and Risk Acceptance Policy

| Field | Value |
|---|---|
| Document ID | P3-D38 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

## Rules

1. Only the Project Owner can accept a risk; AI agents never can.
2. An acceptance names risk ID, rationale, compensating controls, scope, expiry and review date, and is recorded in the repository with the owner's words.
3. **Critical findings may be accepted only with an expiry of at most 90 days and a written plan; nothing Critical may be accepted for real customer data.**
4. Exceptions to a fitness function need technical and business justification, compensating control, expiry (default 30 days, maximum 90) and reassessment.
5. Expired exceptions fail the build or are reported at the next review.
6. Reviewers cannot approve what they authored, once a second person exists.
7. The register is never edited to hide a finding; severity cannot be lowered without new evidence.

## Template

Risk ID; threat; likelihood; impact; severity; controls; treatment; residual; owner; approver; review date; expiry; evidence of approval.

## In force

SR-03 accepted until the pilot begins, then it expires.

**W-1 (2026-12-20), owner-approved waiver of the Phase 2 pre-implementation prerequisites for M-TC1 only** (47). Justification: ADR-030 is the first control every tenant table depends on, and delaying it leaves SR-01 open. Technical: the library has no business logic and no server. Compensating controls: test-first development; tests run against a real PostgreSQL cluster; the secret scan and existing isolation suite must stay green; independent review still required (Gate 18). Risk owner and approver: Project Owner. Expiry: when M-TC1 exit evidence is filed or other product code is proposed (calendar date to be set by the owner, maximum 90 days). Reassessment: at exit.

**W-1 CLOSED 2026-12-20 on the owner's instruction ("all the 4. yes", item 3).** M-TC1 exit evidence is filed (Phase 3 docs 40 and 41; Phase 4 doc 43). No other product code may rely on W-1. Phase 4 additions (`tools/`, `architecture/`, workflow) are engineering tooling, not product code. Pre-implementation prerequisites other than ADR-002 remain unmet for any further product code.
