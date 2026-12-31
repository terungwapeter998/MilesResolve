# Phase 15 — Data model

Migrations `libs/policy/sql/003_decision_policy.sql` and `004_decision_operations.sql`. 004 adds removal by the
`decisions` retention period (the one way a record is deleted), emptying of facts on customer erasure, platform approval,
`duration_ms` and `missing_facts` on records, and `app.decision_simulation` (kind, actor and time of each what-if).

| Table | Holds | Rules |
| --- | --- | --- |
| `app.decision_policy_version` | workspace versions | key (tenant, key, version); text editable only as draft; never deleted |
| `app.decision_policy_event` | every change of state or text | written only by the lifecycle trigger; append-only |
| `app.decision_policy_test_run` | case results for one text and engine | append-only |
| `ai.platform_policy_version` | platform versions | operator-authenticated; recorded in `ai.change`; never edited |
| `app.decision_record` | decisions | unique (tenant, idempotency key); deleted only after retention; only erasure changes it |

## States

`draft → validated → review_pending → approved → published ⇄ suspended → retired`. "Scheduled" and "expired" are read
from `effective_from` and `effective_to`. In force at t: published or suspended and `effective_from ≤ t < effective_to`.
Publishing is never backdated and closes the predecessor at the new start.

## Integrity

`sha256` of each document; a decision names versions with their hashes, and the database checks each is in force. The
record hash covers request fingerprint, outcome, reasons, policies, facts digest, trace, engine and time, so it stays
checkable after facts are erased. Hashes are not signatures.

## Concurrency

Version numbering and publication take an exclusive advisory lock per tenant (and one for the platform); decisions take it
shared. A second request with the same idempotency key waits and receives the first record.

## Time

`timestamptz` in UTC; day arithmetic in the policy's IANA zone.
