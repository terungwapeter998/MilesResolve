# Language and runtime

**Decision: TypeScript on Node 24 for instrumentation and tools, SQL for guarantees, shell for backup and restore.**

Scores 1–5 are engineering judgement, not measurements.

| Dimension | TS | Go | Rust | Python |
|---|---|---|---|---|
| Fit with existing code | 5 | 2 | 2 | 3 |
| In-process instrumentation | 5 | 1 | 1 | 1 |
| Shared types with the platform | 5 | 1 | 1 | 2 |
| Team and repository familiarity | 5 | 2 | 1 | 3 |
| Build complexity | 5 | 4 | 2 | 4 |
| New toolchain needed | 5 | 2 | 2 | 4 |
| Dependency surface | 4 | 4 | 3 | 3 |
| Supply-chain review effort | 4 | 4 | 3 | 3 |
| Deployment artefacts | 5 | 3 | 3 | 4 |
| Container size | 3 | 5 | 5 | 3 |
| Startup time | 3 | 5 | 5 | 3 |
| Memory use | 3 | 4 | 5 | 2 |
| CPU throughput | 3 | 4 | 5 | 2 |
| Tail latency control | 3 | 4 | 5 | 2 |
| Concurrency model for IO | 4 | 5 | 4 | 3 |
| Memory safety | 4 | 4 | 5 | 4 |
| Type safety | 4 | 4 | 5 | 2 |
| Database client maturity | 5 | 5 | 4 | 5 |
| Telemetry libraries | 4 | 5 | 3 | 4 |
| Load-generation suitability | 3 | 5 | 5 | 3 |
| Chaos scripting | 4 | 4 | 3 | 5 |
| Testability | 4 | 5 | 4 | 4 |
| Observability of the tool itself | 4 | 4 | 3 | 3 |
| Long-term maintenance | 5 | 3 | 2 | 3 |
| Cost of being wrong (reversibility) | 5 | 3 | 2 | 3 |

Go would be considered for a separate load generator or collector if measurement shows Node's generator is the limit.
OpenTelemetry was evaluated: not adopted now, because no collector or backend exists and it adds a large dependency tree. Trace
ids use the W3C shape so adoption does not change identifiers.
