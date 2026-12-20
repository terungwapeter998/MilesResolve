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
