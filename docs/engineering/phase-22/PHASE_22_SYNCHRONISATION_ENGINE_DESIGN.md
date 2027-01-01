# Synchronisation

Modes: `full` (paged, checkpoint cursor after every page) and `one` (a record named by a webhook). Manual or every 1 to 168 hours. One open job per installation, and per record. Claim, commit, call, then apply only if the job is still where it was. A crash leaves a five-minute lease. At most 1,000 pages.

Deletion: a record absent from a completed full read with no rejected entries is marked missing, and removed 30 days later.

**Not implemented:** incremental reads by change time, conflict resolution (one source per record), historical backfill beyond a full read. Freshness is `last_seen`; data is never claimed current. A provider listing that changes while being paged can cause a false "missing", corrected by the next read.
