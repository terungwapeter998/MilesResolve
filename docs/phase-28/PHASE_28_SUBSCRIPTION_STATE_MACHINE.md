# State machine

```
pending_payment → active | suspended | cancelled | expired
trialing        → active | past_due | cancelled | expired
active          → past_due | cancelled
past_due        → active | suspended | cancelled
suspended       → active | cancelled | expired
cancelled, expired: end
```

| State | Entitlement | Billing |
|---|---|---|
| pending_payment | not limited until the invoice is overdue | first invoice waiting |
| trialing | plan limits | none; nothing charged for the trial |
| active | plan limits | each period |
| past_due | plan limits; lasts only until the overdue invoice suspends it, or after a trial until the first invoice's due date | continues |
| suspended | no new enforceable use; reading and inbound messages continue | ends at period end |
| cancelled / expired | no new enforceable use | none |

Enforced by `commercial.subscription_guard`. Known weakness: a draft invoice that no operator finalises never becomes overdue.
