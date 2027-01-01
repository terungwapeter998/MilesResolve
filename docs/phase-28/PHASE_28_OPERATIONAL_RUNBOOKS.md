# Runbooks (never exercised)

## First setup
Migrate. Put key files in `deploy/secrets/payments/` (create the folder even if empty) and set `MR_PAYMENT_SECRETS_DIR=/srv/payment-secrets`. Point provider webhooks at `/payments/v1/paystack` or `/stripe` over public TLS. `plan-draft`, `plan-publish` (second operator), `account-create`, `seller-set`, and for each customer country `tax-rate-add` then `tax-rate-approve` (second operator). Add a 0 rate where no tax applies. `account-tax` for exempt or reverse-charge customers.

## Tax rate missing
Confirm the rate with your adviser, add and approve it, finalise the draft with `invoice-finalize`, close the exception.

## Billing exception
`billing-exceptions`; compare with `invoice-lines` and the provider's records; fix by credit, void or manual payment; `exception-close` saying what was found. Never edit rows.

## Unknown payment
Look up the reference or customer email at the provider. Money moved: wait for polling, or for a Stripe start without id, record `payment-manual` after `payment-abandon`, citing the provider transaction. No money: `payment-abandon`.

## Billing work waiting
Check the worker, recovery hold (`recovery-status`), payment secrets, and drafts awaiting `invoice-finalize`.

## Customer blocked in error
Suspended in error: first clear the overdue invoice (`invoice-void`, or `payment-manual` if the money arrived), which for a void must be followed by `subscription-set <subscription> active <reason>`. Setting it active while the invoice is still overdue suspends it again within a minute. Over a limit: `grant-request` then `grant-approve`, short window; a grant does not lift a suspension.

## Notices not being sent
Set `MR_NOTICE_URL` and put the signing key in `deploy/secrets/payments/notice-key`; the worker also needs `MR_PAYMENT_SECRETS_DIR`. The gateway must answer 2xx. `failed` notices are not retried.

## After a restore
Before `recovery-release`: compare provider transactions and the last invoice numbers sent to customers with the restored data.

## Stop enforcement in an emergency
Disable the `zz_commercial_*` triggers as a superuser; record an incident; usage is not counted while disabled.
