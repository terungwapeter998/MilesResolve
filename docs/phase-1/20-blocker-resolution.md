# Blocker Resolution Record

2026-12-20. Written by the AI engineering agent (Claude) on the Project Owner's instruction: "everything or phases that is blocking, fixe it with the best engineering stanadard". These decisions use that delegation. The owner can reverse any of them.

## ADR-009: evidence preservation and erasure

**Decision:**

1. The ledger holds opaque identifiers, not names, addresses, message text or other direct personal data.
2. Where personal data must form part of evidence, it is encrypted with a key unique to the data subject and tenant, held in a managed key service. The chain hashes the ciphertext.
3. References or fingerprints derived from low-entropy personal data use a keyed hash, never a plain one, which could be guessed.
4. Erasure destroys the subject's key and deletes the data held outside the ledger. The record of the action stays.
5. A recorded legal hold suspends erasure.
6. Key backups expire on a stated schedule, so destruction also takes effect on old copies.

**Rejected:** redaction with re-chaining, because it rewrites history (INV-011).

**Cost:** key management per subject; losing a key loses that content. **Not established:** that any regulator accepts key destruction as erasure. Legal advice is still needed (OD-09). Must be in place before the Phase 7 schema.

## Phase 0 open decisions

| ID | Outcome |
|---|---|
| OD-01 | Assumed: no MilesResolve code exists elsewhere. **Owner to confirm** |
| OD-02 | Adopted: eight programs and 30 phases; continuous evolution is an operating process after Phase 30 |
| OD-03 | Adopted: the infographic is illustrative only |
| OD-04 | Adopted: five autonomy levels and the vocabulary rule |
| OD-05 | Adopted: sequencing changes D-1 to D-9 |
| OD-08 | Adopted: read-only order status first, then human-approved refund |
| OD-07 | Recommended yes, **not done**: it copies company documents to GitHub and needs a specific go-ahead |
| OD-06 | **Owner only:** who builds, and the budget |
| OD-09 | **Owner only:** jurisdictions. Until stated, no real customer personal data is used |
| OD-10, P1-DEC-03 | **Owner only:** name the independent reviewers |
| OD-11 | **Owner only:** confirm the group engineering constitution is in force |

## Gate 1.11: independent review

**Still BLOCKED.** A second pass by the same author is not independent review. It found ten missing requirements, raised as [AMD-001](../changes/AMD-001.md), since approved and applied without the elevated review. The findings show the baseline needs that review. It clears when a reviewer other than the author records findings, or the owner explicitly waives it.

## Also checked

All 100 requirements map to a phase inside the program's range in the roadmap (script check).

## Lead engineering decisions

2026-12-20. The Project Owner instructed: "make decision yourself as a lead engineer". These replace the "Owner only" and "not done" outcomes above. Where a fact is unknown, the decision is a working rule and the fact stays unknown.

| ID | Decision | Condition or limit |
|---|---|---|
| Gate 1.11 | **Deferred for Phase 2 only.** Phase 2 design documents may start. The gate is not passed and remains BLOCKED | Independent architecture and security review of the Phase 1 baseline, AMD-001 and Phase 2 must happen before Program I exit, and so before product code |
| OD-10, P1-DEC-03 | Reviewers must be people other than the author; an AI second pass is supporting input only | Nobody is named yet |
| OD-06 | Plan for the owner plus an AI engineering agent | No dated schedule; no paid service or spend without the owner's approval. Budget unknown |
| OD-07 | **Do not copy** the company proposals into the repository; they stay outside it and Phase 0 records their fingerprints | Reversible by the owner. Git history is hard to erase, so the cautious choice is taken |
| OD-09 | Design to the Nigeria Data Protection Act 2023 and GDPR as a working baseline | Jurisdictions unknown; no real customer personal data until they are stated and legal advice is taken |
| OD-11 | Treat the group engineering constitution as binding | Its signature is still unverified |
