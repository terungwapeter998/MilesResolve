# Phase 15 — Deployment and migration

**Not for production until verified.** None of the three migrations has been applied anywhere.

1. Back up. Apply in `db/manifest.txt` order: `policy/003_decision_policy.sql`,
   `evaluation/004_policy_decision_capability.sql`, `policy/004_decision_operations.sql`.
2. Check on a copy first that erasing a message and erasing a customer still work (`operator erase`, the console, and the
   retention job).
3. Deploy console, worker, operator and eval-admin together.
4. Grant `policy_author` and `policy_approver` to different people.
5. Publish platform policies, then workspace policies.

Effects on existing behaviour: new permissions and roles; `support_agent` gains `decision.evaluate`; an added trigger on
message erasure and on customer erasure; a `decisions` retention period, off until set; gauges and six alerts; two
console screens; larger request limit on policy and decision routes. No send or operation rule
changes.

**Back out:** revoke the new role permissions. 003 is forward-only. 004 is reversible once no dataset uses
`policy_decision`. Operating notes: `deploy/README.md`.
