# Phase 15 — Upstream dependency verification

"Present" means the code is in the repository. Nothing was verified by execution for this phase.

| Dependency | Used for | Status |
| --- | --- | --- |
| Identity and permissions (`identity`, `app.require`, `app.decide`) | every policy and decision write | Present; unverified at this commit |
| Tenant context (`app.current_tenant`, forced RLS) | isolation | Present; unverified at this commit |
| Operator authentication (`ai.operator_write`, `ai.change`) | platform policies | Present; unverified |
| Message receipts and erasure (`app.inbound_receipt`, `app.require_content`) | erasing decision facts | Present; unverified |
| Customer links (`linksFor`) | the one server fact | Present; unverified |
| AI gateway, interpretation, agent (Phases 10–12) | not called | No dependency: models take no part in a decision |
| Evaluation (Phase 14) | `policy_decision` capability | Present; never run or compiled |

Last known passing runs predate the later Phase 12 work: unit 368 and architecture 17; database suites AI 31, interpretation
15, agent 28, action 14 and console 63, each with no failures; migration linter clean. Treat them as history, not as evidence
for the current code.

**Gap:** upstream dependencies are not verified at the commit Phase 15 builds on.
