# Providers

| | Stripe | Shopify | Zendesk | Paystack |
| --- | --- | --- | --- | --- |
| List, get, webhook written | yes | yes | yes | yes |
| Documentation checked 2026-12-31 | mostly; get path and rate limit not stated | mostly; legacy REST | partly; paging fields unconfirmed | **no** |
| Unit verified | not run | not run | not run | not run |
| Contract, sandbox, live, production | none | none | none | none |
| Installable | yes | yes | yes | no |
| Writes to provider | none | none | none | none |

Needed for live use: a restricted Stripe key; a Shopify custom-app token with `read_customers`; a Zendesk OAuth token with `users:read`; webhook signing secrets.
