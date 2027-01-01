# Integrity

Per record: SHA-256 of the payload; SHA-256 of all fields including workspace and payload digest; chain digest over the previous one. Per chain head: an ML-DSA-87 signature, written first to an anchor directory, then to the database.

**Guarantee, if the code works as written:** a change, removal or reordering of a sealed record is reported by the next verification, provided either the chain links were not all recomputed, or a signed anchor at or after that record is intact and the signing key is not in the attacker's hands.

**Not covered:** records not yet sealed; records after the last checkpoint against someone who recomputes the chain; anyone who holds the signing key and can write the anchors; capture switched off or triggers disabled before a change (reconciliation reports this for actions only). The ledger is not tamper-proof.
