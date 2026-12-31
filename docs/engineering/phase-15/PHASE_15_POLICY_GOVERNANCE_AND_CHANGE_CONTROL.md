# Phase 15 — Governance and change control

| Step | Who | Enforced by the database |
| --- | --- | --- |
| Draft, edit, validate, test, submit | author | permission |
| Return to draft | author or approver | permission |
| Approve | approver, not creator or last editor, second factor | yes; needs a passing test run of that text |
| Publish | publisher, not creator or last editor, second factor | yes; reason required |
| Suspend | publisher, alone, at once | reason of 10+ characters |
| Lift suspension | a different publisher | yes |
| Retire | publisher | reason |

Approver and publisher may be the same person. Platform policies go `draft → approved → published`; the author can do
neither step. Their cases are run by the operator command at approval and publication, not by the database.

**Emergency.** Suspend. Decisions needing that policy return `POLICY_UNAVAILABLE`, never a looser answer. History keeps
actor, reason, time and previous state.

**Rollback.** A new draft with the old text, through the same steps. There is no one-step rollback, so in an emergency
suspension is the immediate measure.

**Before publishing.** Review the `accept` lists; run impact; read its stated limits. Impact covers this workspace's recent
decisions only and does not detect conflicts with other policies beyond what evaluating them together shows.

**Alerts.** `PolicyChanged` fires on publication, suspension or retirement, at information level.
