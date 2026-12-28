# Orchestration and routing

Written 2026-12-22 by the implementing agent. Not independently reviewed.

Tasks: `triage`, `reply_draft`. One task per message and kind (unique), claimed with `SKIP LOCKED`; a task left running for ten minutes is taken up again.
A route is (task, version, prompt version, models in order of preference). Rows are never edited; rollback is a new row with old values.
A model is excluded for: AI off, not active, not evaluated, unsupported, unpriced, no key, provider not allowed by the tenant, data too sensitive, retention, region. The reasons are stored on the task.
Up to two tries per model, then the next. The worker takes at most one task per tenant per pass.
