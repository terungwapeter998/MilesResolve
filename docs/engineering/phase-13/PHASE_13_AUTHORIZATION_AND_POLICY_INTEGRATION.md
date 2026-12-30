# Phase 13 — Authorization and policy

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

Read tools run with a token carrying the requester, so row security and `app.require` apply to that person and their access is
recorded. Before every tool the broker also asks `app.decide`; only `ALLOW` passes.

The draft is written with the system token because the database lets only the system write proposals; the requester's `ai.use`
is checked first.

The worker now mints tokens naming a principal. It already held the signing key, so it gains no new power, but a compromised
worker could act as any member. A narrower credential needs Phase 6 service identities.

**Phase 15 (policy) and Phase 16 (approval) do not exist.** Nothing here makes a business decision, and no tool needs one.
