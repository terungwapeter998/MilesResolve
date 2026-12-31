# Gaps

| ID | Gap | State after this phase |
| --- | --- | --- |
| G1 | Acknowledgement treated as completion | Closed for endpoints with verification configured (unverified) |
| G2 | No callbacks or status lookup | Written |
| G3 | No named provider | Open: none chosen, no credentials |
| G4 | `reply.send` (`app.action`) is a second, older path | Open: no verification, breaker, request key or evidence event |
| G5 | Per-action Phase 15 decision and Phase 16 authorization are not mandatory | Open: rules always apply; the Phase 16 gate only where enforced |
| G6 | Per-provider concurrency limit | Open: one send per workspace per pass, per worker |
| G7 | Execution ledger | Phase 19 |
| G8 | Retention of actions, evidence and callbacks | Open |
