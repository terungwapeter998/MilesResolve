# Phase 23: policy authoring

- Platform-owned: `platform_mandatory`, `platform` and `jurisdiction` layers. Not reachable here.
- Tenant-adjustable within bounds: the two templates below.
- Tenant-owned full policy documents: authored on the Phase 15 screen.

| Template | Parameters | Bound | Behaviour |
|---|---|---|---|
| return_window | windowDays | 1 to 365 | inside approves, outside rejects, damaged goes to a person |
| refund_review_threshold | currency, autoApproveMaxMinor | 0 to 1,000,000 minor units | above goes to a person |

The 1,000,000 ceiling is an implementation choice that needs a product decision. It applies per currency's minor
unit, so its value differs between currencies.
No templates for priority rules, escalation, routing or communication restrictions.
