# Evaluation contract

`SELECT * FROM app.entitlements()` for the signed-in workspace, requiring `commercial.read`:

| Column | Meaning |
|---|---|
| entitlement, unit, counted | identity and definition |
| limit_value | null is unlimited |
| used | current count or period use, including AI reservations |
| mode | hard, soft, none |
| source | `plan:key:version`, `grant:id`, `subscription`, `none` |
| reason | plan, grant, not_limited, not_governed, subscription_suspended, subscription_ended |
| period_start, evaluated_at | when |

Remaining is limit − used. Missing from the directive's list: tenant id (implicit) and expiry date of a grant. Refusals raise SQLSTATE `53400`, shown as HTTP 409.
