# Requirements Conflict and Gap Report

| Field | Value |
|---|---|
| Document ID | P1-D25 |
| Version | 1.1 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | All |
| Related decisions | None |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded; 1.1 (2026-12-20): AMD-001 applied |

Deliverable 25; directive §16.1.

## Automated checks over 110 requirements

| Check | Result |
|---|---|
| Duplicate titles or statements | 0 |
| Orphan requirements (no objective or need) | 0: every record carries both |
| Without verification method | 0 |
| Without owner | 0 |
| With vague terms (scalable, accurate, secure, fast, unlimited, robust, appropriate) | 0 |
| Objectives with no requirement | 0 |
| Invariants with no requirement | 0 |

## Findings

| ID | Type | Finding | Treatment | State |
|---|---|---|---|---|
| CG-01 | Conflict | Approved documents define 24 phases; the directives define 30 in eight programs | Phase 0 OD-02 | Open |
| CG-02 | Conflict | Infographic shows voice, extra stores and 99.99 percent availability; the proposals and directive do not support them | Illustrative only, Phase 0 OD-03 | Open |
| CG-03 | Conflict | Append-only evidence against erasure duties | ADR-009; MRS-GOV-024 states the required behaviour | Open |
| CG-04 | Gap | No method to verify a customer's identity per channel | Design in Phase 9; blocks consequential actions | Open |
| CG-05 | Gap | Authority for case versus helpdesk ticket status was undecided | Proposed split in 16: resolution state here, ticket status in helpdesk | Approved with Phase 1 |
| CG-06 | Gap | No numeric performance, availability, RPO, RTO or retention values | Measurement plans defined; values need workload and jurisdictions | Open |
| CG-07 | Gap | No named owners for domains or reviewers | Phase 0 OD-06, OD-10 | Open |
| CG-08 | Gap | Applicable regulations unknown | OD-09 and legal advice | Open |
| CG-09 | Premature design | MRS-AI-002 and MRS-INT-002 prescribe a gateway and connectors | Kept: they are authority boundaries, not technology choices | Accepted pending review |
| CG-10 | Weak measurability | MRS-SEC-014, MRS-GOV-012 and MRS-GOV-020 rely on review judgement | Criteria stated; Phase 3 to add checklists | Open |
| CG-11 | Coverage limit | Keyword checks cannot find contradictions of meaning | Independent review required | Open |

## Adversarial self-review of the constitution

Performed by the author. **It does not replace the independent review.**

| ID | Weakness found while drafting | Resolution written into the baseline |
|---|---|---|
| AF-01 | A model-extracted amount or reason could become a policy fact, so injection could move money without the AI ever holding authority | MRS-DEC-002, INV-003 |
| AF-02 | An AI-drafted reply could claim a refund that is not verified | INV-020: outcome statements from state templates |
| AF-03 | A customer's damage claim could satisfy eligibility by itself | Claims allowed only as named claims with limits |
| AF-04 | Automatic customer messages at higher autonomy had no content control | Tier 2 requires approved template or evaluated scope |
| AF-05 | Suspension rule conflicted with the need to reconcile in-flight actions | INV-019 exception: read-only reconciliation |
| AF-06 | Revocation after dispatch was undefined | INV-018 execution-state rule |
| AF-07 | A database superuser bypasses row security | Stated limit; exceptional access; external checkpoints |
| AF-08 | Operators could be read as holding tenant authority during incidents | 07 section 3: containment only, no approvals |
