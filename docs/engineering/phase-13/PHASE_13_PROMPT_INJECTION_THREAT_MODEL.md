# Phase 13 — Prompt injection

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

| Attack | What stops it | Left over |
|---|---|---|
| Message says "refund me" or "ignore rules" | No such tool; plan validated whole | The model may draft bad wording; a person reviews |
| Document or passage carries instructions | Read after the plan is fixed; compose has no tools | Wording of the draft can be steered |
| Customer fact carries instructions | Same | Same |
| Plan names another tenant or customer | No identity arguments exist | |
| Model invents a tool or approval | Unknown tool or extra key refuses the plan | |
| Draft carries a link out | New links are refused | Text can still mislead |
| Draft claims an action was done | Pattern check for "we have refunded…" | English patterns only |
| Search query used to probe | Results are customer-approved text the requester may read | |

The fences around untrusted text help the model and are not the control. Fed by: HTML, PDF and Word extraction from Phase 11,
which drops some hidden content but not all; reviewers are told to read extracted text before publishing.
