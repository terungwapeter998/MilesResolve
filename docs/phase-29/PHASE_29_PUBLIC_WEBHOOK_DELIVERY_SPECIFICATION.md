# Webhooks

Events: `message.received`, `action.state_changed`, `workflow.finished`, built from an allowlist of internal fields. Body: `{id, type, version, occurredAt, data}`. Headers: `mr-delivery`, `mr-signature`.

The delivery row is written in the event's own transaction. States: pending → delivered, exhausted or cancelled. Eight attempts, 30 s doubling to 1 h with jitter (about an hour in total), 10 s timeout. Only 2xx counts, meaning received and nothing more. An address with 20 exhausted deliveries in a row is paused. At least once, no order promised; deduplicate by `id`. Replay sends the same body and id. Kept 30 days.

A paused address collects no new events. Each worker sends at most 20 per round, 5 per address, waiting for the slowest.
