# Versions

| Connector | API version | Selection |
| --- | --- | --- |
| Stripe | 2026-12-16.endive | `Stripe-Version` header |
| Shopify | 2026-10 | URL path |
| Zendesk | v2 | URL path |

A change of API version is a new connector version: new manifest and registry row; existing installations stay on theirs. Withdraw a row to stop one. **Gap:** the code holds only one manifest per provider, so two versions cannot run side by side, and there is no deprecation monitor or upgrade action.
