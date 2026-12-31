# Principals, resources and operations

Principals are Phase 6's: `human` and `service`. Phase 16 stores no identity of its own. Agents and integrations are service principals.

Resources: `action`, `customer`, `membership`, `policy`, `configuration` (the workspace itself).

| Operation | Permission | Lowest risk | Machines |
| --- | --- | --- | --- |
| action.execute | action.request | high | no |
| customer.read | customer.read | low | yes |
| customer.export | customer.read_sensitive | high | no |
| customer.merge | customer.merge | high | no |
| customer.erase | customer.erase | critical | no |
| role.assign | role.assign | high | no |
| role.revoke | role.revoke | moderate | no |
| policy.publish | decision_policy.publish | high | no |
| ai.configure | ai.administer | high | no |

**Only `action.execute` has an enforcement point.** For the others, Phase 16 answers and records, and the existing checks on those screens decide as before.
