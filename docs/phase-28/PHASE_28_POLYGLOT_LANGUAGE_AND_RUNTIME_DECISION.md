# Language decision

**Chosen: TypeScript for orchestration, SQL/PL/pgSQL for invariants.** No new runtime.

| Concern | TypeScript + Postgres | Go / Rust service | Python |
|---|---|---|---|
| Money safety | BigInt and `bigint` columns; no floats | good | good with Decimal |
| Concurrency at quota | solved in the database, language irrelevant | same | same |
| One transaction with the metered write | yes (triggers) | no, needs messaging | no |
| Build, deploy, on-call, skills | already in place | second toolchain | second toolchain |
| Volume | unmeasured; low expected | advantage only at scale | none |

Revisit if measured metering load shows the triggers slowing message intake. The dimensions not tabled (ecosystem, memory, startup, supply chain, testing, hiring) do not favour adding a runtime for a workload this size; none was benchmarked. No AI is used in any monetary calculation.
