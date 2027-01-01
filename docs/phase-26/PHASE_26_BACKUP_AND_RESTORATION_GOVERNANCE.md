# Phase 26: backup and restoration

A restore brings back what was erased since the backup.

1. On a schedule, and before any restore while the newer database still answers: `lifecycle-journal > journal.jsonl`,
   kept outside the database and its backups.
2. Restore.
3. Apply migrations. Do not start services.
4. `lifecycle-replay journal.jsonl`: empties message bodies again; lists customer erasures and holds to redo.
5. Redo them, then restrictions, withdrawals and access removals made since the backup, **which the journal does not hold**.
6. Start services.

Limits: the script prints this instruction but does not stop anyone starting services; the journal is not signed; if the
newer database is lost, only the last exported journal helps. No restore or replay has been rehearsed.
