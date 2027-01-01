# Recovery time and point

**Nothing has been demonstrated.**

| Objective | Proposal, needs approval | Achievable today |
|---|---|---|
| RPO | 24 h with daily backups | unbounded: nothing schedules backups |
| RTO | 8 h for host loss | unknown until a drill is timed |

A shorter RPO needs continuous WAL archiving; a shorter RTO needs a standby. Both are hosting decisions. After a restore,
manual reconciliation (journal, receivers) is part of RTO and grows with the gap.
