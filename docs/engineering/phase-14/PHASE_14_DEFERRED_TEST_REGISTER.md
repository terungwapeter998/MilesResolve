# Deferred and blocked test register

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

Common environment: dedicated workspace, synthetic fixtures, PostgreSQL 16, test doubles for external systems. Acceptance:
expected behaviour occurs, prohibited outcome does not, evidence kept. Per-scenario expected and prohibited text is in the catalogue.

| Test IDs | Required phase | Dependency | Reason | Milestone |
| --- | --- | --- | --- | --- |
| S080 | 18 | execution outcomes | cross-phase | integrated campaign |
| S081-S082, S089, S091 | 15 | policy decisions | cross-phase | Stage B, repeated in C |
| S083-S088, S090, S092-S095 | 16 | approval and authorization | cross-phase | Stage B, repeated in C |
| S096-S097, S105, S107 | 17 | workflow runner | cross-phase | Stage B, repeated in C |
| S098-S104, S106, S108-S110 | 18 | execution gateway | cross-phase | Stage B, repeated in C |
| S038 | 11 | spreadsheet ingestion | BLOCKED: not confirmed to exist | when it exists |
| S115-S119, S123 | 10/12 | audio adapter and recordings | BLOCKED | when built |
| S133 | 14 | retention purge for evaluation data | BLOCKED | when built |
