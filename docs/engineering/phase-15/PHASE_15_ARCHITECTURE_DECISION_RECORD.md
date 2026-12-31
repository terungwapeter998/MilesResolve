# Phase 15 — Architecture decision record

## ADR-15-1 A new engine beside the existing outbound rules

**Decision.** Add versioned decision policies; leave `send_refusals` and `operation_refusals` as they are.
**Rejected.** Replacing them: it would silently change what may be sent or done (a stop condition).
**Cost.** Two places hold rules until Phase 16 connects decisions to authorization.

## ADR-15-2 Evaluate in TypeScript, govern in PostgreSQL

**Decision.** A pure function evaluates; the database enforces lifecycle, separation of duties, immutability and isolation.
**Rejected.** Evaluating in PL/pgSQL (hard to test and simulate); an external engine such as OPA or Cedar (a new runtime,
language and failure mode for a need this size).
**Cost.** The database cannot confirm that a stored outcome follows from its facts (risk R-02).

## ADR-15-3 Policies are data with a closed set of operators

No code, expressions, functions, network or store access in a policy. Numbers are integers; money is minor units.

## ADR-15-4 Most restrictive outcome wins

Layers order the explanation; they never let one policy relax another.
**Rejected.** Priority-based override between policies: it would let a tenant weaken a platform rule.
**Cost.** An exception must be written into the policy that would otherwise restrict.

## ADR-15-5 No cache

Versions are read per decision, under a shared advisory lock that publication takes exclusively. There is no cache to go
stale. To be revisited only with measurements.

## ADR-15-6 Inside the monolith

`modules/policy`, joined by `apps/console`, `apps/operator`, `apps/worker` and `apps/eval-admin`. No new deployment.
