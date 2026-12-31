# Phase 17 and 18 contracts

**Phase 18:** call `app.authz_consume(grant, operation, resource type, resource id, fingerprint, audience)` in the transaction that records the attempt. Only `consumed` allows the operation.

**Actions today:** the worker passes over an enforced action until a release exists, then uses it. A retry needs the used grant unrevoked and the requester still permitted.

**Phase 17:** decision, request state and blockers are readable. A workflow step that creates an action still needs the person who started it to release it, so an enforced workflow waits for that person.

Phase 19: decisions, votes and grants are kept with identifiers; no ledger was built.
