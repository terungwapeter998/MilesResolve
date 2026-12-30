# Phase 13 — Agent configuration

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

A definition version fixes the purpose, tools, step limit (0–5) and time limit (1–120 s). Versions are never edited or removed.
`ai.agent` names the active version and can disable the agent. A run takes the active version when it is admitted and keeps it.

Only a platform operator with a signed-in second-factor session writes these, through `apps/ai-admin`:
`add-agent-version`, `set-agent`, `set-tool`, `retire-tool`. Every change is recorded in `ai.change`. The console shows them
read-only, because a workspace must not change what applies to every workspace.

Rolling back is `set-agent` to an earlier version. There is no separate approval step between writing and activating a version:
one operator can do both. That is a gap against the brief.

Prompts, models and routes are versioned and evaluated under Phase 12.
