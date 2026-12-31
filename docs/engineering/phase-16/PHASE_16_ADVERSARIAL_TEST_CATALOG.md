# Adversarial cases to run (none run)

| Case | Expected |
| --- | --- |
| Insert a PERMIT without the permission | refused |
| Insert a decision with risk below the floor | raised to the floor |
| Vote on your own request | refused |
| Vote without a second factor | refused |
| Use a grant twice | `already_used` |
| Use a grant for another record | `different_operation` |
| Use after the rule changes | `rule_changed` |
| Use after the approval is revoked | `revoked` |
| Set request state to approved by SQL | refused |
| Another workspace's decision id | not found |
| Agent asks for a refund action | `DENY` |
| Release an action someone else asked for | refused |
