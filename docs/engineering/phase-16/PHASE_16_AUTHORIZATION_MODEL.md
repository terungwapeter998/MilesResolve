# Authorization model

- Default deny: no permission means `DENY`; an unknown operation means `INVALID_CONTEXT`.
- Platform minimums live in `ai.authz_operation` and change only by migration.
- A workspace rule can disable an operation, raise its risk, add approvals or a second factor, set amount thresholds, require a business decision, and (actions only) enforce.
- Rules are versioned and never edited. A new version makes earlier decisions unusable.
- There is no rule that grants access.
