# Risks and deferred decisions

Status: written by the development agent for this phase; not independently reviewed.

| Id | Item | Severity (developer view) | Needs |
|---|---|---|---|
| P8-R1 | Container files never built or run | Medium | Docker |
| P8-R2 | No deployment target, TLS certificate, managed secret store or backups | High before real use | hosting decision (Phase 27) |
| P8-R3 | 90-day content retention is a developer default | High before real data | owner approval |
| P8-R4 | Rate limits are per process and peer address | Medium | edge control |
| P8-R5 | No provider or mail forwarder connected | Medium | owner: first source |
| P8-R6 | No business consumer; ordering and contracts unproven by real use | Medium | customer and case definitions approved, Phase 9 |
| P8-R7 | Operator actions are SQL only; connection setup is unaudited SQL | Medium | admin interface |
| P8-R8 | Metrics and alert rules never scraped; no tracing | Low | monitoring stack |
| P8-R9 | Records, events and deliveries grow without limit | Low now | retention decision |
| P8-R10 | Phases 5 to 8 unmerged, unreviewed and not run on Linux | Medium | pull request, CI, review |

## Owner decisions
1. Approve or change the 90-day retention, the 100,000 backlog limit and the request limits.
2. First external source.
3. P1-DEC-05: may internal case work continue while the helpdesk is down? Nothing built depends on it yet.

## Not built, and why
| Item | Reason |
|---|---|
| Customer, case, conversation consumers | later phases; their definitions await approval |
| Outbound messaging, provider adapters | no provider chosen; outbound is an execution-gateway capability (later phase) |
| Message broker | no measured need (trade study) |
| Identity and tenant events, processed-event replay, consumer backfill | no consumer exists to use them |
| Tracing, admin screens | no monitoring stack or user interface in the product yet |
| Independent review | cannot be done by the author |
