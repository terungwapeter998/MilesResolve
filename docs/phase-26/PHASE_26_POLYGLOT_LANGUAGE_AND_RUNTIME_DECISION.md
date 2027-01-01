# Phase 26: language and runtime

TypeScript on Node for the module, routes, worker and commands; SQL and PL/pgSQL for constraints and enforcement.

| Alternative | Why not |
|---|---|
| A policy language or engine (Rego, Cedar) | Phases 15 and 16 already decide policy and authorization; a second engine would compete |
| Rust or Go service for deletion | No measured load; deletion is small batches next to the data |
| Python for discovery or classification | Classification is a list in code; nothing is inferred from content |

No dependency was added.
