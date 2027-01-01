# Dependencies

"Present" means seen in source. No phase was re-verified by running it.

| Phase | Gives the ledger | Captured | Note |
| --- | --- | --- | --- |
| 0 to 4 | Rules, threat model (asks for chained, anchored audit), delivery | n/a | This phase answers that requirement |
| 5, 6 | Tenant token, principals, permissions, security events | security events, admin changes | `identity.security_log` not captured |
| 7 | Domain tables | by reference | |
| 8 | Outbox and relay | **no** | Capture is by trigger, not events |
| 9 | Customer context | reads of it | Merges and fact changes not captured |
| 10 | Interpretation | **no** | |
| 11 | Knowledge | **no** | Retrievals not captured |
| 12, 13 | Model attempts, agent runs and tools | yes | |
| 14 | Evaluation | **no** | |
| 15 | Decisions | decision records and rule checks | |
| 16 | Decisions, requests, votes, grants | yes | Never run |
| 17 | Runs, history, tasks, signals, approvals | yes | Never run |
| 18 | Actions, attempts, provider reports, callbacks | yes | Never run |

Dependency direction: every domain writes its tables; triggers copy an allow-list of columns to `ledger.intake`; the ledger process seals; console and verifier read. No domain reads the ledger.
