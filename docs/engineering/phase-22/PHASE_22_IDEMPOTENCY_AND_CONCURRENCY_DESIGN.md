# Idempotency and concurrency

Records upsert by provider id; events only when the mapped content hash changes. Receipts unique by body digest. Jobs claimed with `SKIP LOCKED` and applied only at the same page count. Configuration saves need the current revision. Webhooks for a record being fetched wait for that fetch to finish. One runner loop per worker: a slow provider delays others (no bulkheads).
