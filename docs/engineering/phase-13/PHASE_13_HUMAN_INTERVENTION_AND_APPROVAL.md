# Phase 13 — Human intervention

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

A person can: stop a run; approve or reject a draft (high-risk drafts need `ai.administer`); take and close a handoff;
switch agents or tools off; set limits. All are attributed and recorded.

A handoff opens when a run ends handed_off, failed, timed_out or requires_review. It carries the message reference, reason and
run state; the steps are in the run's trace. No assignment to teams, no due times, no notification.

A draft that read knowledge cannot be approved after that version is withdrawn or replaced.

Approval **before** an action is Phase 16 and does not exist. Pause and resume are not built: a run lasts under two minutes.
Clarifying questions to the customer are not built.
