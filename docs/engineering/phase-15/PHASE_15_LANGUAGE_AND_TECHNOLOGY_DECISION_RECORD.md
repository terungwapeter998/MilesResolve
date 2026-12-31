# Phase 15 — Language and technology

**Decision.** TypeScript and PostgreSQL, as the rest of the repository. No new dependency.

| Criterion | Assessment |
| --- | --- |
| Determinism | Enough: integers within safe range, sorted iteration, no I/O in the domain |
| Types | Strict settings already in use; documents still validated at run time |
| Transactions and isolation | PostgreSQL forced RLS, triggers and advisory locks already the pattern |
| Performance | Not measured. No evidence that another language is needed |
| Operations | No new runtime, build step or deployment |

| Alternative | Why not |
| --- | --- |
| OPA / Rego | Another runtime and language; tenant lifecycle would still have to be built |
| Cedar | Built for authorization, which is Phase 16's subject |
| Rust or Go service | A network boundary and a second codebase with no demonstrated need |
| PL/pgSQL engine | Poor testability and simulation |

Revisit if measured evaluation time or policy expressiveness becomes a real limit.
