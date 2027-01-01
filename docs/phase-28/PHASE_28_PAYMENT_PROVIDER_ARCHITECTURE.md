# Providers

Interface: `start(checkout)` → started, refused, unknown; `status(ref)` → paid, waiting, failed, unknown.

| | Paystack | Stripe |
|---|---|---|
| Start | `transaction/initialize` | Checkout session with idempotency key |
| Our reference | payment id | `client_reference_id` |
| Status | `transaction/verify/:ref` | session retrieve |
| Signature | HMAC-SHA512 of body, secret key | `t.body` HMAC-SHA256, webhook secret, 5 minutes |

Keys are files in `deploy/secrets/payments/`. Custody of workspace customers' funds and card data: none. Flutterwave: not built. Provider account and environment are whatever the key belongs to; nothing checks that test and live are not mixed.
