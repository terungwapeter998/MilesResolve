# Billing engine

Worker, every minute for period work:
1. `processRequests` — subscribe, change, cancel, pay.
2. `applyEvents` — verify notices, ask the provider.
3. `reconcilePayments` — chase unanswered payments.
4. `rollPeriods` — close and open periods, draft invoices.
5. `ageDebts` — past due, suspended.
6. `detect` — disagreements.

Each period is closed in one transaction with the subscription row locked; uniqueness on (subscription, reason, period_start) prevents a second invoice. A worker down for several periods catches up one period per pass.

Reproduction: an invoice line carries plan version, period, used, included and block size.
