# Phase 26: retention and lifecycle

Periods are set where they were before: content retention per connection, `retention.setting` by the operator, customer
retention per workspace, fixed periods for analytics (400 days) and report runs (90 days).

The `retention_policy` register records what a period is meant to be and why: category, trigger, days, action, what
enforces it, basis. **Saving an entry changes no period and deletes nothing, and nothing compares the two.**

Added by Phase 26: expiry skips held rows; a held customer is not past retention.

Records with no period are kept. There is no general retention engine, archive tier or calculation of per-record deletion
dates. No period is proposed here: choosing them is a legal and business decision.
