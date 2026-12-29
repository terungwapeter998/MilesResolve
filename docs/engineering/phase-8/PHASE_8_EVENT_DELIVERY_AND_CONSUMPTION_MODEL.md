# Delivery and consumption

Status: written by the development agent for this phase; not independently reviewed.

**Guarantees.** Publication is atomic with the change that causes it. Delivery is at least once. A handler's effect **in this database** commits together with `processed`, so it happens once. Nothing is promised for effects outside the database, and handlers must not make them. No global order.

**Consumer contract** (`Consumer` in `libs/events/src/relay.ts`): a stable name, a subscription row per type, accepted versions, a handler that only uses the transaction it is given. The tenant token lasts at most 60 s, which bounds a handler.

**Ordering** is off by default. With `ordered = true` a delivery waits while an earlier one for the same aggregate is pending or parked, so a parked event blocks its aggregate until an operator acts. Order is publication order; producers of one aggregate must serialise on it, or an earlier sequence number can commit later.

**Consistency.** Consumers are eventually consistent; no lag target is agreed. A decision must read the owning module's current state, not a consumer's copy. There are no projections yet.

**Fairness and backpressure.** Each claim takes at most `perTenant` rows per tenant, tenants in turn. Relays process one delivery at a time, so concurrency is the number of relays. Under overload work waits in the table; nothing is dropped. Ingestion limits are per connection. Intake refuses a tenant with `MR_MAX_PENDING_PER_TENANT` (default 100,000) pending deliveries, answering 429; the count is re-read every five seconds per process, so it can be overshot. There is no delivery circuit breaker or priority class.
