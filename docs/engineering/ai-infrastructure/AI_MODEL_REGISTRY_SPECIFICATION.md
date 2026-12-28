# Model registry

Written 2026-12-22 by the implementing agent. Not independently reviewed.

`ai.model`: identity (provider and model id, immutable), state, capabilities, output limit, timeout, prices and price version, retention days (unknown is NULL), region, most sensitive data allowed.
States: DISCOVERED, CONFIGURED, EVALUATING, APPROVED, ACTIVE, DEGRADED, DISABLED, DEPRECATED, REVOKED (final).
Enforced by the database: a new row is unapproved; APPROVED and ACTIVE need a price and a passed evaluation; only an approved model is activated; only an operator with a live second-factor session writes; every write is kept in `ai.change`.
Routing additionally needs the **latest** evaluation for that task and prompt version to have passed, so a failed regression run stops traffic at once.
`config/models.example.json` holds published IDs and prices as of 2026-12-22; Gemini prices and most retention terms are left empty on purpose.
