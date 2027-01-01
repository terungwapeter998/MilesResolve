# Decisions

Proposed; no one has approved them.

| ADR | Decision | Why | Cost |
|---|---|---|---|
| 01 | Keep the modular monolith | no measured need to split | shared failure domain |
| 02 | Own metrics and logs, no OpenTelemetry yet | no backend to receive it | no distributed traces |
| 03 | Liveness reports stuck loops; never a provider | restarting does not fix a provider | needs sensible loop limits |
| 04 | Recovery hold gates send and delete, closed on doubt | a restore forgets both | a database fault also pauses work |
| 05 | Only a superuser places a hold; an authenticated operator releases it with a note | placing is part of restore | no in-app emergency stop |
| 06 | Backups encrypt with age or refuse | silent plaintext is worse than a failed job | existing schedules must set a variable |
| 07 | Incidents and exercises in the platform schema, captured by the ledger | tamper evidence without a new tool | not a paging system |
| 08 | No replica or second region now | hosting is undecided | long recovery, data loss since last backup |
