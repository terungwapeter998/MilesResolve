# Aggregation and reconciliation

Billing sums events in `[period_start, period_end)` at period close; it does not read counters. The invoice line stores used, included and block size.

Counters serve enforcement and display and are checked against events.

Late arrivals: an AI task that succeeds after its period has been billed is recorded in that period and not charged. Accepted in favour of the customer; no late-usage report exists.
