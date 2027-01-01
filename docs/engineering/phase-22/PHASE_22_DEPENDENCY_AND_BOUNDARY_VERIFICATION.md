# Dependencies and boundaries

**Phases 0 to 21 are not verified**: nothing was run. Used from source: tenant context (5), permissions (6), events (8), evidence capture (19).

| Boundary | How it is kept |
| --- | --- |
| 8 events | publishes `integration.record_changed`; no second bus |
| 9 customer truth | external records are a separate table; none is written into customers |
| 12 AI | no model call made |
| 13 agents | no connector tool exposed |
| 16 authorization | permissions only; no write to providers exists to authorize |
| 17 workflow | not used; reads are their own durable rows |
| 18 execution | adapters are read only; no action is sent |
| 19 evidence | triggers add to the ledger; no other ledger |
| 20, 21 | not changed |

The transport moved from the execution module to `libs/transport`, so Phase 18 behaviour depends on that move being faithful: untested.
