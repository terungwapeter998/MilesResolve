# Phase 12 — Language

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

**Decision:** TypeScript run directly by Node 24, with rules in PostgreSQL (PL/pgSQL).
**Why:** the gateway waits on network calls and short transactions; it is not compute-bound. The platform, its types and its tests
are already TypeScript, and money rules must sit next to the data. **Rejected:** Go or Rust service (a second runtime and a network
boundary with no measured need); Python (same, and weaker typing at the boundary).
**Revisit when:** measured gateway overhead or memory, not provider latency, limits throughput.
