# Phase 24: duplication and ownership

| Data | Owner | Continuity's use |
|---|---|---|
| messages, senders, connections | interaction | read |
| identity links, verified identifiers | customer | read |
| cases and their messages | support | read |
| actions | execution | read; two triggers refuse or stop replies |
| agent runs and steps | agent-runtime | two triggers refuse under takeover |
| conversation, decision, message placement, handoff, preference | **continuity** | owned |

The reads are listed in `tools/ci/check_sql_ownership.py` (eight tables), which widens that control.

Duplication that remains: `interaction/application/conversations.ts` still computes its own per-connection grouping
for the existing Conversations screen and summaries, and support intake groups messages into cases its own way. The
three can disagree. Retiring the computed grouping is follow-up work.
