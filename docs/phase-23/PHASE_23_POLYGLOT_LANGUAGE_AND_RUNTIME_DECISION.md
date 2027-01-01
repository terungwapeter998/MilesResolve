# Phase 23: language and runtime decision

## Decision
TypeScript for domain, API and worker figures; SQL (PL/pgSQL) for invariants; plain browser JavaScript for the
screen, as the console already does. No new language, dependency or deployable.

| Criterion | TypeScript (chosen) | Go | Rust | Python |
|---|---|---|---|---|
| In the repository | application code | none | none | tests, CI |
| Toolchain on this machine | Node 24 | not installed | installed | installed |
| Direct calls into Phase 15 and 17 | yes | no | no | no |
| Workload fit | small documents (64 KiB, 40 nodes) | distribution, which does not exist here | parsers; there is none | analysis, not built |
| Cost of adoption | none | build, deploy, contracts | build, FFI or service | service |

## Per component
- Compiler and validator: TypeScript. A second language would need a second copy of the step contract.
- Publication: one database transaction. Nothing is pushed to runtimes, so there is nothing for Go to distribute.
- Expressions: none introduced. Conditions remain Phase 15's declarative rules.
- AI assistance: not built. If built, it goes through the Phase 12 gateway.
- No JSON Schema or graph library; the field schema drives both forms and checks.

## Evidence limits
**No benchmark was run.** The choice rests on the size limits and integration cost, not measured performance.

## Revisit when
Validation shows in console latency, tenants need an expression language, or configuration must be distributed to
separate runtimes.
