# Phase 23: node contracts (version 1)

| Node | Settings | Ports | Carried out by | On failure or timeout |
|---|---|---|---|---|
| action | operation, compensate? | next | Phase 18 | run fails; unknown needs a person |
| approval | approvals, expiresMinutes | next | Phase 17 | rejected or expired fails |
| task | title, timeoutMinutes, onTimeout | next, declined? | Phase 17 | per onTimeout |
| wait | minutes | next | Phase 17 | none |
| decision | decisionType, timeoutMinutes | next | Phases 15, 17 | rejected or unsettled fails |
| branch | decisionType, when, timeoutMinutes | next, matched | Phases 15, 17 | unsettled takes neither path |
| signal | signal, timeoutMinutes, onTimeout | next | Phase 17 | per onTimeout |
| event | eventType, timeoutMinutes, onTimeout | next | Phases 8, 17 | per onTimeout |
| parallel | tasks, signals, timeoutMinutes, onTimeout | next | Phase 17 | a declined task fails |
| end | none | none | Phase 17 | n/a |

Permissions belong to the executing subsystem. Definitions hold names and settings; action arguments are supplied
when a run starts. Retry is Phase 18's.
Not offered because nothing executes them: trigger, communication, connector, AI, explicit failure and retry nodes.
