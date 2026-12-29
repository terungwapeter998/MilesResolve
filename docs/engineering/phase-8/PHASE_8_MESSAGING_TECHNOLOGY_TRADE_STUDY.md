# Messaging technology trade study

| Criterion | PostgreSQL outbox and relay | RabbitMQ | Kafka | Redis queue |
|---|---|---|---|---|
| Atomic with domain state | Yes, same transaction | No, still needs an outbox | No, still needs an outbox | No |
| Durability | Database durability and backups | Good with quorum queues | Very good | Depends on persistence settings |
| Delivery | At least once | At least once | At least once | At least once at best |
| Ordering | Per key, enforced by claim query | Per queue | Per partition | Weak |
| Throughput | Bounded by the database; measured in the verification report | Higher | Much higher | Higher |
| Tenant isolation | Same row security as all data | Separate model to build | Separate model to build | Separate model to build |
| Operations and cost | None added | A cluster to run | A larger cluster to run | A service to run |
| Migration away | Relay is the only reader; point it at a broker | | | |

**Selected: PostgreSQL (restates approved ADR-004, "broker later").** Revisit when a measured load test shows the claim or delivery path cannot meet an agreed latency target, or when a consumer must run outside this database.
