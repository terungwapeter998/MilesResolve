# Events and notices (never run)

Published on the platform event bus, version 1, schemas in `libs/events/contracts/`:

| Type | When | Data |
|---|---|---|
| commercial.subscription_changed | state or plan change | subscriptionId, state, planKey, planVersion |
| commercial.invoice_changed | finalised, paid, voided | invoiceId, number, state, currency, totalMinor |
| commercial.entitlement_exhausted | AI allowance first refused in a period | entitlement, periodStart |

Written to `commercial.outbox` with the change; the worker publishes per workspace. A suspended or terminated workspace's events wait. No consumer subscribes yet.

## Notices
Invoice issued, due soon, due today, paid, voided; trial started and ending; active, suspended, cancelled, expired; plan changed; allowance used up. Shown on the Subscription screen and, with `MR_NOTICE_URL`, posted to a mail gateway as `{noticeId, to, subject, text}` signed with HMAC-SHA256 in `x-mr-signature` over `time.id.body`. "Sent" means accepted by the gateway. Notices carry no amounts; the invoice download shows them. The gateway address must be public HTTPS.
