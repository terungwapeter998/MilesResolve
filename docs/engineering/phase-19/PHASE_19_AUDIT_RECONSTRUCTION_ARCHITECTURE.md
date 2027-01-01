# Reconstruction

By action, workflow run or correlation id. It takes the matching records, then up to three hops over decision and request ids and annotations, at most 5,000. Each record is re-hashed; unsealed matches are counted.

Returned: records, integrity findings, waiting count, ordering statement, and for actions a completeness assessment. It does not walk the chain or check signatures; the ledger process does. Queries by customer, provider reference or time range are not built.
