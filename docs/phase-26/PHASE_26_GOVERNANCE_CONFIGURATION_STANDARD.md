# Phase 26: configuration

Two settings per workspace: require an approved supplier (off by default) and allowed regions (empty). Changing them needs
`privacy.approve`. Preview shows providers used in the last 30 days and active connectors that no approval covers.

A workspace can only add restrictions; it cannot weaken platform controls.

Shortfalls: one person can turn enforcement off; earlier values are not kept; changes take effect at once; Phase 23's
versioned configuration is not used.
