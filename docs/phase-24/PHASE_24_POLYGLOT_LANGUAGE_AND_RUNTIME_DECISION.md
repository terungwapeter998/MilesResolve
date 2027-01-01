# Phase 24: language and runtime decision

**TypeScript and SQL, plain browser JavaScript. No new runtime.**

| Candidate | Would suit | Why not now |
|---|---|---|
| TypeScript | rules, routes, worker; shares the console and module contracts | chosen |
| Go | high-concurrency gateways and long-lived connections | no gateway or persistent connection exists to carry |
| Rust | bounded parsing of hostile media or protocols | intake parsing is unchanged; no media is handled |
| Python | summaries, translation, analytics | none built; summaries exist behind the Phase 12 gateway |

The 25-dimension scoring in the directive was not produced: with no new workload there is nothing to measure it
against. No benchmark was run. Revisit when a real-time or voice channel is added.
