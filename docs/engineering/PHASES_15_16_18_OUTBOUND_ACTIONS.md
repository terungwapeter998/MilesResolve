# Phases 15, 16 and 18 — outbound actions (first slice)

Written 2026-12-30. The migrations apply to a fresh database; **their behaviour has not been tested**, and nobody independent
has reviewed them. This is one action, not the whole of the three phases.

**Action:** `reply.send` posts an approved draft's text to an HTTPS address an operator configured for the connection the
message came in on. The agent cannot ask for it.

| Phase | Module | Does | Does not |
|---|---|---|---|
| 15 policy | `modules/policy` | Platform switch (off by default), versioned workspace rules, one refusal function used at request and again before sending, decisions kept | General rule language, other actions, conditions on amounts or jurisdictions |
| 16 approval | `modules/approval` | A second person approves exact text, destination and policy version for 24 hours; reject, revoke | Multi-step or group approval, delegation, notifications |
| 18 execution | `modules/execution` | Claim, commit, send once; succeeded, failed or unknown; a person settles unknown | Retries, compensation, batching, payments or account changes |

**States:** denied; awaiting_approval → approved | rejected | cancelled | expired; approved → executing | denied | cancelled |
expired; executing → succeeded | failed | unknown; unknown → succeeded | failed (by a person).

**Safety properties intended:** every rule is a database trigger; nothing is sent without a committed claim; a claimed send is
never taken again; private and local addresses are refused at connection time; no redirects; "succeeded" means the receiver
accepted it, nothing more.

**Open:** the tenant's administrator holds every permission including approve (only the requester is excluded); no rate limit
per destination; action records have no retention period; no independent security review of the outbound request path.

This changes the Phase 13 statement that no consequential capability exists: one now does, behind a person's request and a
second person's approval, outside the agent. Phase 17 (workflow) is still not built.
