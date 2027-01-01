# Modules

One module, `support`, owning the `app.support_*`, `app.case_*` and `app.intake_failure` tables and the `support` schema functions. Splitting case, queue, SLA and resolution into separate modules was rejected: they change in one transaction.

Depends on: identity (permissions), interaction (receipts), customer (links), execution (operations), events, ledger. Nothing depends on it. Transaction boundary: one request, one transaction; intake and sweep run per workspace.
