# Technology

TypeScript, PostgreSQL and plain browser JavaScript retained. No new dependency or service.

| Choice | Why | Rejected |
| --- | --- | --- |
| Rules in triggers | Holds for every writer; repository convention | Service-layer checks only |
| Business time in SQL | Time zone rules are in the database; one implementation | A second copy in TypeScript |
| Database sweep for timers | Survives restarts and repeats safely | In-memory timers; a workflow per case |
| Polling intake | Receipts are already the durable queue | A new event consumer |
| Messages as operations | One sending path, approved and recorded | A support-only sender |

Revisit polling and the sweep when volume is measured.
