# AI ledger

Written 2026-12-22 by the implementing agent. Not independently reviewed.

`app.ai_event`: written only by triggers on policy, task, attempt and proposal changes; never updated or deleted; each row hashes the previous one for the tenant. `app.ai_ledger_broken_at()` finds the first altered row. No prompt, message or model text is stored. It is not the business record, and it cannot detect removal of the newest rows by a superuser.
