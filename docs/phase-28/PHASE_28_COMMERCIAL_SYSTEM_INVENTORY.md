# Commercial system inventory (after Phase 28, unrun)

| Part | Location |
|---|---|
| Schema, guards, enforcement, metering | `libs/commercial/sql/001_commercial.sql` |
| Money arithmetic | `modules/commercial/domain/money.ts` |
| Payment adapters | `modules/commercial/infrastructure/providers.ts` |
| Billing jobs | `modules/commercial/infrastructure/billing.ts` |
| Workspace reads and requests | `modules/commercial/infrastructure/store.ts` |
| Payment notice intake | `apps/ingest/payments.ts` |
| Worker runner | `apps/worker/commercial.ts` |
| Console routes and screen | `apps/console/commercial-routes.ts`, `public/commercial-views.js` |
| Operator commands | `apps/operator/cli.ts` (commercial section) |
| Alerts | `deploy/alerts.yml` (3 rules) |
| Unit tests | `apps/test/commercial.test.ts` (never run) |

Tables: `commercial.` entitlement_kind, plan, plan_limit, account, account_tenant, subscription, subscription_event, entitlement_grant, request, invoice_counter, invoice, invoice_line, credit_note, payment, provider_event, billing_exception; `app.` usage_event, usage_counter, usage_reservation.
