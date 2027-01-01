# Subscription lifecycle

| Operation | Trigger | Effect |
|---|---|---|
| Subscribe | request | pending_payment and first invoice; or trialing if the plan has a trial and the account never had one |
| Activate | invoice paid | active |
| Renew | period end | new period, renewal invoice with the closed period's overage and per-seat or tiered charges |
| Trial end | period end | past_due until the first invoice is paid |
| Upgrade | request with a higher flat fee | immediate; proration invoice |
| Downgrade or equal flat fee | request | recorded, applied at period end |
| Cancel | request | at period end; immediate if not yet paid |
| Resume | request | clears the pending cancel |
| **Overdue** | **the day after the due date** | **suspended at once; no grace period (owner's decision)** |
| Recovery | invoice paid, nothing else overdue | active |
| Expire | suspended at period end | expired, final invoice for usage |
| Operator change | `subscription-set` | allowed transitions only |

Warnings before suspension: a notice up to three days before the due date and on the day. Each state change is in `subscription_event`, the ledger, an event and (where useful) a notice.
