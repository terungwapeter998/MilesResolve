# Technology

TypeScript and PostgreSQL retained; no new dependency.

| Choice | Decision | Why not the alternative |
| --- | --- | --- |
| Capture | Database triggers | Events can be lost or forged by a producer; triggers are atomic with the change |
| Store | Same PostgreSQL, schema `ledger` | A second database adds a distributed commit without a separate operator to protect it |
| Sealing | Separate step, per-workspace advisory lock | Chaining inside business transactions serialises a workspace's writes and invites deadlocks |
| Hash | SHA-256 (built into PostgreSQL and Node) | SHA-512 gives no needed margin here |
| Signature | ML-DSA-87 (Node, OpenSSL 3.5) | Ed25519 is not post-quantum |
| Merkle trees | Rejected | Per-record chain plus signed heads covers verification; trees would shrink export proofs, not yet a problem |
| New language | None | Work is I/O and hashing |
