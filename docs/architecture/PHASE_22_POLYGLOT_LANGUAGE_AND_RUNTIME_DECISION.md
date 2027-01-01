# Phase 22 language and runtime decision

**Decision: TypeScript only, inside the existing modular monolith. Go, Rust and new Python components are not introduced.** No new deployable.

## What exists
| Language | Owns |
| --- | --- |
| TypeScript (Node 24) | every application module and process |
| SQL / PL/pgSQL | data rules, isolation, lifecycles |
| Python | migration and provisioning tools, CI checks, database test suites |
| JavaScript | browser screens, some database checks |
| Go, Rust | none |

## Workload
The connector work is waiting on provider HTTP calls, a few pages per installation, and hashing small webhooks. No throughput requirement is recorded anywhere, and **nothing was measured**, so there is no evidence that Node is insufficient.

## By language
| | For | Against here |
| --- | --- | --- |
| TypeScript | already owns transport, secrets, intake, workers, tests | one event loop per process |
| Go | strong concurrency and networking | second toolchain, a rewrite of the guarded transport, contracts across processes, no measured need |
| Rust | memory safety for hostile parsing | payloads are bounded JSON parsed by the runtime; no custom parser or cryptography exists |
| Python | data processing, mapping inference | AI calls must use the existing gateway, which is TypeScript; no inference pipeline was built |

Criteria of the mandate not listed above (libraries, SDKs, deployment, observability, cost, team, support): each favours what exists, since any addition starts from nothing. No provider SDK is used.

## Security and operations
One supply chain (`pg`, `pdfjs-dist`), one image, one logging scheme. Credentials are read by the worker only.

## Contracts across languages
None needed. Existing: JSON Schema event contracts.

## Alternatives rejected
Separate connector service in Go; a Rust webhook parser; a Python mapping service. Revisit when measurement shows: event-loop delay from connector work, memory pressure from large pages, or a need to isolate hostile file formats.

## Migration
None.
