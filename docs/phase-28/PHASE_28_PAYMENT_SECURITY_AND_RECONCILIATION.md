# Payment security and reconciliation

Separate records: attempt (`initiated`), at provider (`pending`), unanswered (`unknown`), notice received, notice verified, status asked, `confirmed`, invoice paid, subscription active.

- A redirect changes nothing.
- A forged notice is filed, fails verification, changes nothing. A forged copy cannot occupy a real event's key. At most 50 notices per payment.
- Weakness: someone knowing a payment id could fill those 50 slots; the worker's own status checks still find the payment.
- Amount or currency mismatch opens an exception and confirms nothing.
- One payment in flight per invoice; unknown outcomes are never retried automatically.
- Unanswered Stripe starts have no id: an operator checks Stripe, then `payment-abandon`.
- Chargebacks and disputes are not detected.
