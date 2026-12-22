# Language and technology decision (ADR-P8-01)

Status: proposed by the development agent; within approved ADR-004 and ADR-011.

**Decision: keep TypeScript on Node 24 and PostgreSQL. Add no language, runtime, broker or library.**

- Workload: I/O-bound receipt, signature check, one database transaction, later handlers that update the same database. Node handles this; no measured need says otherwise.
- The outbox must commit with domain state, so it lives in PostgreSQL whatever transport is chosen.
- HMAC and constant-time comparison: `node:crypto`. HTTP: `node:http`, as identity already does. Database: `pg`.
- Contracts: JSON Schema files (ADR-011), checked by a small validator for the subset used. A full validator library was rejected for now: one more supply-chain dependency for one event type. Replace it if contracts need more than type, required, properties, pattern, enum and length.
- Rejected: a second language (two toolchains, a second tenant-context implementation); CloudEvents as a wire format (nothing leaves the process; the envelope fields map to it if that changes).
- Security and observability stay as they are: database roles, forced row security, injected log callbacks.
