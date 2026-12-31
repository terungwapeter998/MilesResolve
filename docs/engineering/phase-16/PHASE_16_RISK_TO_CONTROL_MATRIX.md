# Risk to control

| Level | Second factor | Independent approvals | Machines |
| --- | --- | --- | --- |
| informational, low, moderate | only if the rule says | only if the rule says | if the operation allows |
| high | yes | 1 | no |
| critical | yes | 2 | no |

Computed in `app.authz_minimum` and in `domain/risk.ts`; the stricter applies.
