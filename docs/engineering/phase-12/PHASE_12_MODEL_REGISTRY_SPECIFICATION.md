# Phase 12 — Model registry

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

`ai.model`: `provider:model_id`, capabilities, output and optional input token limits, timeout, prices with a pricing version,
retention days, region, highest data class, state. States: DISCOVERED, CONFIGURED, EVALUATING, APPROVED, ACTIVE, DEGRADED,
DISABLED, DEPRECATED, REVOKED, with transitions enforced. Re-enabling a disabled model needs a new passed evaluation.
The model id is the provider's name for it: a provider changing what is behind that name is not detected.
