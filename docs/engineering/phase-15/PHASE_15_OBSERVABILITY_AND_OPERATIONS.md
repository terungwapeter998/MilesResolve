# Phase 15 — Observability and operations

## Signals

- Gauge `mr_policy_decisions_last_hour{outcome}` from the worker.
- Alerts `PolicyEvaluationBroken` (errors or conflicts) and `PolicyUnavailable`.
- Per decision: correlation and causation ids, policy versions, engine version.
- History of every policy change in `decision_policy_event` and `ai.change`.

**Missing:** latency, missing-fact rate, version usage and simulation activity metrics; alerts for shifts in outcome mix,
unauthorized attempts or policy changes.

## Runbooks

**Wrong decisions.** Read one with `GET /api/decisions/{id}`; replay it; suspend the policy if it is at fault; draft a fix;
test, approve, publish.

**`PolicyUnavailable`.** List policies; look for suspended or expired versions, or a decision type nobody has written.

**`PolicyEvaluationBroken`.** Filter decisions by type; the reasons name `invalid_policy` or `policies_conflict`.

**Complaint about an outcome.** The record gives rules, facts used and versions. It does not show that the facts were true.

**Platform policy.** `operator platform-policies`, then `operator platform-policy <key> <version> suspend "<reason>"`.
