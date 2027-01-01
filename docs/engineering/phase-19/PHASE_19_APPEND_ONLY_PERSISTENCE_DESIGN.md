# Append-only

- Applications have no insert, update or delete on `evidence`, `payload`, `head` or `intake`. Only `ledger.seal` writes the chain, and it takes no content from its caller.
- Public execution is revoked on the privileged trigger functions, and capture refuses any table but its producer's own. Without both, a role with temporary-table rights could have attached capture to its own table and forged evidence (found by automated review, fixed, untested).
- Triggers refuse update, delete and truncate, including by the functions' own role.
- Payload is deleted only after an erasure row exists.
- Corrections are annotations; the original is untouched.

A database superuser can disable triggers and rewrite rows. That is what checkpoints and anchors are for.
