# Residency profiles

A versioned, two-person record: allowed AI regions and whether webhooks may be used. An approved version never changes.

| Rule | Enforced by |
|---|---|
| workspace served only in its region | tenant verification function |
| AI only in allowed regions; unknown region refused | router filter and `residency_ai` trigger on attempts |
| no webhooks when forbidden | endpoint insert and event fan-out triggers |

Queued deliveries created before a profile forbade webhooks are still sent; remove the addresses.

Storage, backup, logging, support access, connectors and keys are **not** restricted by a profile. Do not offer those as controls. Classification per data class (Phase 26) is not yet linked to residency.
