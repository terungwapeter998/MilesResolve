# Phase 13 — Runbooks

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

Commands are in `deploy/README.md`. None of these has been rehearsed.

**Stop all agents now:** `ai-admin set-agent support_reply <version> DISABLED "why"`. No new run is admitted. Stop running ones
in each workspace, or block the draft tool: `set-tool reply.propose off "why"`.
**One tool misbehaves:** `set-tool <tool> off "why"`; takes effect before its next use.
**One workspace:** its administrator unticks "Allow agent runs".
**Stuck runs:** Agents page. Check the worker is running; after ten minutes a claimed task is taken over and the run goes to
review.
**requires_review:** open the trace; check whether a draft exists; decide on it; close the handoff.
**Provider outage:** `ai-admin set-provider <name> DISABLED "why"`.
**Cost spike:** lower the hourly limit or monthly budget; read attempts in the trace.
**Suspected leak across workspaces:** disable the agent, preserve the database and ledger, verify the chain
(`app.ai_ledger_broken_at`), then investigate.
