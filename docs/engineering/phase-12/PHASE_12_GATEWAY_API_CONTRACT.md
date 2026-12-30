# Phase 12 — Gateway API

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

In-process: `enqueue`, `request`, `requestAgain`, `runNext`, `storeAgentDraft` and `ask` (for the agent), `overview`, `setPolicy`,
`pendingProposals`, `decide`, `taskTrace`, `evaluate`, `createProvider`, `createBreaker`.
HTTP (console): GET `/api/ai`, POST `/api/ai/policy`, `/api/ai/tasks`, `/api/ai/proposals/:id`; GET
`/api/receipts/:id/interpretations`. There is no endpoint that accepts a prompt, so no external inference API exists.
Operator: `ai-admin` add-model, set-state, set-provider, add-prompt, set-route, publish, rollback-route, evaluate, probe, show.
