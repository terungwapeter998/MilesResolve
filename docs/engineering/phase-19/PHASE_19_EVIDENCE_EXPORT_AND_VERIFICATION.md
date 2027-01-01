# Export

JSON: records with content (or erased), chain links up to the first covering checkpoint, that checkpoint, and a digest. The digest is recorded in the ledger.

`node apps/ledger/verify-export.ts <file> <public keys>` checks every record, its place in the chain and the signature, with no database.

It does not prove nothing was left out. Unsigned if exported before a checkpoint. Get public keys from the operator, not from the export. At most 5,000 records. JSON only; no CSV or PDF, no expiring download, no rate limit beyond the console's.
