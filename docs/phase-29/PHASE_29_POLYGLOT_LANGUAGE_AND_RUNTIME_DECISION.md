# Languages

Decision: TypeScript on Node for the API, webhook worker and SDK; SQL for invariants; Python only for existing database tooling. No new language.

| Candidate | For | Against now |
|---|---|---|
| Go for webhook dispatch | cheap concurrency | I/O bound at unknown, likely small volume; second build, transport and SSRF code to keep identical |
| Rust | memory safety for crypto | only standard HMAC/SHA from Node is used |
| Python | analysis | no analysis workload added |

No benchmarks were run. Reconsider Go if measured delivery backlog grows with worker CPU or connection limits that more workers cannot relieve.
