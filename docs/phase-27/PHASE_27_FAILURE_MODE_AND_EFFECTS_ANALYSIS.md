# Failure modes and effects

Severity (S), likelihood (L), detectability (D; high = hard to see), 1–5, by judgement.

| Failure | Effect | S | L | D | Control | Residual |
|---|---|---|---|---|---|---|
| Database host lost | total outage, data since backup gone | 5 | 2 | 1 | backups | no schedule, no standby |
| Restore then resend | customers contacted or charged twice | 5 | 2 | 4 | hold | operator judgement at release |
| Restore resurrects erased data | privacy breach | 5 | 2 | 4 | journal replay | manual export |
| Secrets not copied | cannot restore | 5 | 3 | 5 | documented | nothing checks |
| Nobody paged | long outage | 4 | 4 | 5 | alert rules | no routing |
| Worker stuck | silent backlog | 4 | 3 | 2 | heartbeats | no auto-restart |
| Lost reply on action | uncertain outcome | 4 | 3 | 2 | unknown state | manual reconcile |
| Disk full | writes fail | 4 | 3 | 4 | none in platform | host monitor |
| Certificate expiry | sign-in or sends fail | 3 | 3 | 4 | none | host monitor |
| AI outage | manual handling | 2 | 3 | 1 | breaker | — |
