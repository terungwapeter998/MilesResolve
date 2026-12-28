# Language and technology decision

Written 2026-12-22 by the implementing agent. Not independently reviewed.

## Decision
TypeScript on the existing runtime, PostgreSQL for state and queue, provider APIs called with the built-in `fetch`. No new language, service or dependency.

## Alternatives
| Option | Why not |
|---|---|
| Python service for AI | A second runtime, deployment and tenant-isolation path for work that is waiting on network I/O |
| Official provider SDKs | Three more supply-chain dependencies with their own retries and logging; we need a narrow request and response |
| LLM gateway product or framework | Moves routing, keys and policy outside our control |
| Message broker for tasks | Volume does not justify it; the table with `SKIP LOCKED` is enough |

## Evidence and cost
The work is I/O-bound; the codebase is typed and tested in one language. Cost of the choice: we track API changes ourselves and must run live checks on each adapter.

Gemini uses `generateContent`, which Google documents as fully supported, although it now recommends the Interactions API for new projects; only the former's shapes could be verified in enough detail.

## Revisit when
Streaming or multimodal work is needed, an adapter breaks more than once a quarter, or task volume outgrows the table queue.
