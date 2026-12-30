# Phase 13 — Tool contracts

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

| Tool | Arguments | Answer | Limit |
|---|---|---|---|
| `customer.context.read` | none | `{linked, facts[], conflicts[]}` | 8 kB, 5 s |
| `knowledge.search` | `query` text, 1–200 | `{passages[], conflicting}` | 16 kB, 5 s |
| `reply.propose` | `reply` text, 1–4,000 | `{drafted: true}` | 1 kB, 5 s |

Arguments: an object with exactly the named text fields. Answers: exact keys, checked types, size limit; anything else is a
failure (`bad_output`), and for a write the outcome is unknown.

Idempotency: a step is (run, step number) and is inserted before the tool runs; a second insert is refused. One draft per task.
Retries: none. Cancellation: checked before each tool and enforced by the database fence; an abort signal is passed to
adapters but the database adapters do not act on it.

Versions: each step records the tool version. No two versions exist yet, so compatibility between versions is untested design.
