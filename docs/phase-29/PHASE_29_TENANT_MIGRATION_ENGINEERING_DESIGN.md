# Tenant migration (written, never run)

`move-request` (operator at the source) → `move-approve` (a second operator; the workspace stops being served) → stop both workers → `tools/db/tenant_move.py preflight | copy | cutover`.

- Preflight refuses pending event deliveries, actions executing, retrying or unknown, unsealed evidence, differing migrations, or a workspace already present.
- Copy carries every row with the workspace's `tenant_id`, plus rows those refer to (people, credentials, billing account, plans, apps), in one transaction with triggers off, then compares counts and digests.
- Cutover compares again, marks the source `moved` first, then opens the destination. A failure between leaves it served nowhere; run cutover again.
- `move-abort` works until cutover; the destination copy then has to be removed by hand.

Not moved: files (connector credentials), webhook master key (secrets change), sessions, sandboxes. Not built: purge of source data (so no move back), downtime-free migration, verification of the evidence chain's signed checkpoints at the destination.
