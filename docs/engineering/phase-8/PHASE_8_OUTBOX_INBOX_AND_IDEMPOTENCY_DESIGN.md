# Outbox, inbox and idempotency

Status: written by the development agent for this phase; not independently reviewed.

- **Outbox:** `app.event`, immutable, written in the publisher's transaction. A trigger writes one `app.event_delivery` per subscriber in the same transaction.
- **Inbox:** that delivery row. Its key (tenant, consumer, event) is the deduplication identity, and `processed` is final.
- **Transaction boundary:** claim (attempt + lease, committed) then handle (lock row, check attempt number, run, mark `processed`, commit). A crash before the commit leaves no effect.
- **No dispatcher publishes to anything external**, so there is no publish-then-crash duplicate. Adding a broker would introduce one, and consumers already tolerate it.

| Kind of repeat | Handling |
|---|---|
| Transport redelivery | delivery row is final |
| Provider redelivery | receipt unique on connection and message id |
| Same message id, new content | refused as conflict |
| Two different messages with equal text | both kept |
| Sender that changes the message id on retry | **not detected**; a provider adapter must supply a stable id |
| Repeated business command | `app.idempotency_record` (Phase 7); ingestion does not need it |

**Retention:** none. Tables grow without limit; see the retention assessment.
