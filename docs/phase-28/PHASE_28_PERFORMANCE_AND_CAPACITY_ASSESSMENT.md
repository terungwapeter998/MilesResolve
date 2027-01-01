# Performance and capacity

**No measurement was taken.**

Expected costs to measure: each inbound message adds an event insert and a counter upsert; one counter row per workspace and meter is a contention point under bursts; seat and connector checks are rare; `detect` scans all invoices every minute and will need bounding as they grow; `usage_event` grows without a retention rule.

Tests to run: message intake throughput with and without triggers; 100 concurrent AI tasks at the limit; period roll with 10,000 subscriptions.
