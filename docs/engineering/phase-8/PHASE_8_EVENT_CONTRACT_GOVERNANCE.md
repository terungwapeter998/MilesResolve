# Event envelope and contract governance

Status: written by the development agent for this phase; not independently reviewed.

## Envelope (`app.event`)
| Field | Meaning | Set by |
|---|---|---|
| id | this event | database |
| tenant_id | owner, checked by row security | token |
| type, version, category, producer | contract identity and owner | type catalogue; publisher cannot choose owner or category |
| aggregate_type, aggregate_id, aggregate_version | what it is about; optional version is unique | publisher |
| correlation_id | ties one request's chain together | publisher; ingestion creates it |
| causation_id | the event that caused this one; same tenant, chain at most 8 | publisher |
| occurred_at / recorded_at | publisher's claim / database time | publisher / database |
| data | payload, at most 8 KiB | publisher, checked against the contract |
| seq | publication order | database |

Not included: trace id (no tracing system), signature (nothing leaves the database), data classification (kept per type).
Idempotency keys are separate: provider message id for receipts, `app.idempotency_record` for business operations.

## Rules
- One file per type and version: `libs/events/contracts/<type>.v<n>.schema.json`, with its digest in `lock.json`; a test fails if a published file changes.
- Any change to required fields, names, types or meaning needs a new version and a new row in `events.event_type`.
- `additionalProperties: false`: an unknown field is refused. A consumer lists the versions it accepts; any other is parked, never reinterpreted.
- Deprecation: publish both versions until every consumer accepts the new one, then stop publishing the old; keep its schema for replay.
- Validation happens on publish and again before handling. The database checks type, version, size and publisher, not the payload schema: a role with publish rights could store an invalid payload, which the relay would park.
- Fixtures and examples: `libs/events/test/contracts.test.ts`.
