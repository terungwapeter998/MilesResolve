# Technology

Retained: TypeScript on Node for adapters and workers, PostgreSQL triggers for the state rules. No new dependency.

| Alternative | Why not |
| --- | --- |
| Separate execution service | A network boundary and second deployment with no demonstrated load or isolation need |
| Message broker for dispatch | The action row is already the durable queue; `FOR UPDATE SKIP LOCKED` claims it |
| Go or Rust workers | Sending is I/O bound; a second toolchain to secure and operate |
