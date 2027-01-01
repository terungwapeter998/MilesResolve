# Repository forensics

Targeted reading of the areas below, on top of commit 8235f44 and the uncommitted Phase 19 work. **Nothing compiled, run or applied**, by the owner's instruction.

- Inbound: signed webhooks and forwarded email into `app.inbound_receipt`; sender in `app.interaction_sender`; content readable only by `mr_content`.
- Conversations: computed on demand (72-hour gap), not stored.
- Outbound: `reply.send` for approved AI drafts only; Phase 18 operations for configured action types, each needing at least one approval.
- Nearest to a case: `app.agent_handoff` (a failed agent run, with due time and assignee) and workflow tasks. No case, queue or service level existed.
- UI: server-rendered static files, one script per area, fixed routes in `apps/console/api.ts`.
- Rules live in PostgreSQL triggers and row security; TypeScript asks.

Defect found while working: Phase 19's capture function could be attached to any table (fixed).
