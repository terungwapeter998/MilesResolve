# Accounts and workspaces

`account 1—n account_tenant 1—1 tenant`; `tenant 1—n subscription` over time, one live.

| Action | Who |
|---|---|
| Create account, link workspaces, change billing email | platform operator with second factor |
| See subscription, usage, invoices | `commercial.read` |
| Subscribe, change, cancel, pay | `commercial.manage` with second factor |
| Publish plans, grant overrides, credit | two platform operators |

A platform administrator of a workspace has no operator commercial authority. Each workspace sees only its own rows; the account record is not exposed to workspaces at all. One trial per account. A workspace cannot move to another account: that needs a designed migration.

Lifecycle: new and unsubscribed (unlimited), trialing, pending payment, active, past due, suspended, cancelled or expired, subscribed again. Enterprise terms are a plan version made for the customer, paid manually if off-provider. History is never deleted.
