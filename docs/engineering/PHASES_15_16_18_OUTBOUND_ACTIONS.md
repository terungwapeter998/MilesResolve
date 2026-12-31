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

## Further actions and workflows (Phase 17), added 2026-12-31

**Nothing below has been run, compiled or tested.** No written briefs exist; these are the assumptions taken.

- Types (`refund.request`, `account.change_request`) and their closed argument lists are added by migration, not by operators.
- No rule means denied. The rule states amount ceiling, currency, approvals (1 to 5), time to approve and send, and daily count.
- Approvers are distinct and never the requester. One revocation or rejection ends the request.
- Sent once unless the operator declares the endpoint idempotent; then up to the configured attempts, waiting 30 s, 60 s, ...
- An unknown outcome is settled by a person. A later known failure never overrides an earlier unknown attempt.
- A workflow is a straight list of action, approval and wait steps. Arguments are fixed by the person who starts the run; no
  branching, no compensation, no timers beyond waits and deadlines.
- Suggestions can be stored and turned into requests by a person. **No agent produces them yet.** Wiring: a runtime tool
  (no send permission) whose port calls `suggestOperation` of the execution module with the run's task and message ids.

**Open:** arguments may hold personal data and are not reached by customer erasure or retention (a person with
`policy.manage` can erase them once settled; suggestions are erased with their message). Approvers who lose their role after
approving still count. No duplicate detection across requests. No independent review.
