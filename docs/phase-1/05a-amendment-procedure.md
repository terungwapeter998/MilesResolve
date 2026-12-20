# Constitutional Amendment and Governance Procedure

| Field | Value |
|---|---|
| Document ID | P1-D18 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | MRS-GOV-002, MRS-GOV-012 |
| Related decisions | None |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 18; directive §18.

## Required content of an amendment

Amendment identifier (AMD-nnn); original clause; proposed change; reason; supporting evidence; affected requirements; affected programs and phases; security implications; data integrity implications; reliability implications; operational implications; migration implications; risk assessment; required approvals; effective version.

## Procedure

1. Open `docs/changes/AMD-nnn.md` with every field. "None" needs a sentence saying why.
2. Impact review against the traceability matrix.
3. **Elevated review** for tenant isolation, AI authority, deterministic authorization, execution integrity or evidence preservation: a named architecture reviewer and a named security reviewer, neither the author, record their findings.
4. Project Owner approves or rejects in a dated record naming the commit.
5. Apply, bump version, update traceability, tag `constitution-vX.Y`.

## Versioning and publication

Major: a clause or invariant weakened, removed or given a different meaning. Minor: added or strengthened. Patch: wording with no change of meaning. The effective version is the latest approved tag. Statuses: DRAFT, UNDER_REVIEW, PROPOSED, APPROVED, SUPERSEDED, REJECTED. APPROVED is set only with the approval record.

No implementation team may weaken an invariant by code, configuration or exception outside this procedure. Time-limited risk exceptions never cover INV-001, INV-003 or INV-004.
