# Phase 13 — Loop and behaviour containment

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

Loops are prevented by shape: one plan, no replanning, no tool that starts a run, no delegation. Per run: at most two model
calls, five planned tools plus the draft, 120 s, repeated calls refused. Per workspace: concurrent and hourly limits, the
monthly budget and per-request ceiling. No progress measure or repeated-output detector is needed while nothing iterates;
both become necessary if replanning is ever added.
