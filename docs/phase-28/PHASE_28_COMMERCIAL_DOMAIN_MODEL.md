# Domain model

| Concept | Table | Identity and rules |
|---|---|---|
| Plan version | plan, plan_limit | (key, version); immutable once drafted limits are published |
| Account | account | legal name, billing email, country |
| Payer link | account_tenant | one per workspace |
| Subscription | subscription, subscription_event | one live per workspace; full state history |
| Grant | entitlement_grant | time-boxed, two operators |
| Request | request | what the workspace asked and what happened |
| Usage | usage_event, usage_counter, usage_reservation | events append-only; counters derived |
| Invoice | invoice, invoice_line | gapless number at finalisation; amounts never change |
| Credit note | credit_note | against a finalised invoice, never above its total |
| Payment | payment, provider_event | one in flight per invoice |
| Exception | billing_exception | opened by the system, closed by a person with findings |

Tenant, legal entity, account, subscription and user are distinct records.
