# Financial integrity

| Risk | Control |
|---|---|
| Double invoice | unique (subscription, reason, period) |
| Double charge | one payment in flight per invoice; Stripe idempotency key |
| Altered invoice | guard refuses; ledger hashes |
| Number gaps | counter updated in the finalising transaction |
| Over-credit | total checked under a lock |
| Paid without money | provider query; manual payment needs a named operator (single) |
| Money against void invoice | `paid_after_void` exception |
| Lost usage | same transaction as the fact |

A database superuser can bypass all of these; the ledger helps detect it.
