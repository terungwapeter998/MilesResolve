# Migration integrity and recovery (never exercised)

Integrity: per-table row count and digest at both ends, before and at cutover; the result is stored on the move. Unreferenced sequence numbers are renumbered and excluded.

Risks to test first: the foreign-key closure missing a relation that has no constraint; a shared row differing between regions (aborts); workspace files; checkpoint signatures verifying with another region's key; duplicate billing if both regions invoice the same period.

Recovery: before cutover, abort. After cutover the source stays closed; the destination is the only writable copy.
