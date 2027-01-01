# Commercial architecture

```
operator CLI ─ plans, accounts, approvals ─┐
console ─ read / commercial.request ───────┤
provider ─ POST /payments/v1/* ─ file ─────┤→ PostgreSQL (guards, limits, meters, ledger)
worker (mr_maintenance) ─ requests, notices, periods, ageing, reconciliation ─┘
                          └─ HTTPS to Paystack / Stripe
```

- The workspace asks; it never writes a subscription, invoice or payment.
- The public intake holds no payment secret; it files a notice.
- The worker verifies the signature, then asks the provider; only that answer confirms money.
- Entitlements are decided by one database function and enforced where the row is written.
- Without a subscription a workspace behaves as before.
