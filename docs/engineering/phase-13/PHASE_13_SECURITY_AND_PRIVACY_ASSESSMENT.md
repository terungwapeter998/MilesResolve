# Phase 13 — Security and privacy

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

This is the author's own assessment, not an independent one.

**Assets:** tenant and customer data, drafts, knowledge, permissions, budget, records. **Actors:** malicious customer or
document author, malicious or removed member, other tenant, compromised worker, provider.

**Controls:** forced RLS; requester-scoped reads; no identity arguments; closed tool list; whole-plan validation; output
checks; redaction and classification before disclosure; budget; database state guards and fences; hash-chained record.

**Privacy:** no message or draft content in runs, steps, events or logs; search arguments kept as a digest; drafts are erased
with their message. Run and step records have no retention period (open).

**Findings open:** F1 a compromised worker can act as any member (needs service identities). F2 handoffs and run records are
never purged. F3 redaction and the action-claim check are pattern-based. F4 draft wording can be steered by hostile text.
F5 one operator can publish and activate a definition alone. F6 no independent review.
F7 found by the commit review and fixed: tool results were not counted in data classification.
