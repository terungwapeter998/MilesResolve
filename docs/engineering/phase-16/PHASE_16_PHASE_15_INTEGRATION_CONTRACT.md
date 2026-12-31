# Phase 15 integration

A rule may name a business decision type. `app.authz_business_problem` reads the record itself and accepts it only if it is of that type, about the same record (or the action's order or account reference), under 24 hours old, `APPROVED_BY_POLICY` or `CONDITIONALLY_ELIGIBLE`, and no policy it used has since been suspended or retired.

| Problem | Outcome |
| --- | --- |
| missing | REQUIRES_ADDITIONAL_EVIDENCE |
| unrelated | INVALID_CONTEXT |
| expired | EXPIRED_AUTHORIZATION |
| conflict | POLICY_CONFLICT |
| rejected | DENY |
| unsettled or withdrawn | INDETERMINATE |

Phase 16 never changes a business decision.
