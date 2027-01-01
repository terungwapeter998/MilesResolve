# Dependencies and contracts

| Depends on | Used for | State |
|---|---|---|
| Tenant registry | workspace identity | read only; not changed |
| Identity and permissions | `commercial.read`, `commercial.manage` (second factor) | extended |
| Operator authentication | every operator change | reused |
| Evidence ledger | 7 producers `commercial.*` | extended |
| Transport (`libs/transport`) | provider calls: HTTPS, public addresses, no redirects | reused |
| Recovery hold (Phase 27) | billing stops after a restore | reused |
| AI, messaging, workflow, connector tables | triggers that meter and limit | coupled: a column rename there breaks these triggers |
| Event bus, workflows, approval module | not used | see gap register |

External: Paystack and Stripe HTTP APIs, written from published interfaces and never called.
