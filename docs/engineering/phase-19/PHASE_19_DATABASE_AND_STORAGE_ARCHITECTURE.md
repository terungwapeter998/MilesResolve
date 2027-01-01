# Storage

Migration `ledger/001`: tables class, producer, intake, evidence, payload, head, checkpoint, verification, annotation, discrepancy, hold, retention, erasure, access, export, installed. Indexes by action, workflow, correlation and source key.

No partitioning, object storage or search engine. Every captured change costs an intake row, later an evidence row and a payload row. History before installation is not backfilled. Recovery is forward only.
