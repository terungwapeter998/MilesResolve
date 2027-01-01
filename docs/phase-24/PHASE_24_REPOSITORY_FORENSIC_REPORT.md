# Phase 24: repository forensic report

Branch `phase-11-knowledge` at `8235f44`, with Phases 19 to 23 uncommitted in the working tree. Node 24, TypeScript,
PostgreSQL 16, browser JavaScript, Python test drivers. No Go or Rust source. A modular monolith.

| Observed before Phase 24 | Evidence |
|---|---|
| Inbound channels are signed `webhook` and forwarded `email` only | `libs/interaction/sql/001_inbound_webhook.sql` |
| Messages are stored once per connection and provider id; content erasable | same |
| A "conversation" is computed on read: one sender, one connection, 72-hour gap | `modules/interaction/application/conversations.ts` |
| Identity links and verified addresses belong to Phase 9 | `libs/customer/sql/001_customer_identity.sql` |
| Outbound is a reply, sent as a Phase 18 action tied to a case | `libs/support/sql/001_support.sql` (`support.message_send`) |
| Agent runs are tied to one message | `libs/agent-runtime/sql/001_agent_runtime.sql` |
| No consent or contact preference store | no table found |
| No customer-facing chat, SMS, voice or social adapter, no customer login | `apps/` |

Phases 19 to 23 had not been applied or compiled before 2026-12-31; see `docs/phase-23/` for the repairs. This
inspection was targeted at communication paths. It did not re-audit all of Phases 0 to 23.
