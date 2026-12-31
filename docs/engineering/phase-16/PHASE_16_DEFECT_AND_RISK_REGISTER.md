# Open risks

| ID | Risk | Severity |
| --- | --- | --- |
| R1 | Nothing has been compiled, applied or run | Critical |
| R2 | Step-up has no freshness or per-operation challenge | High |
| R3 | Only external actions are gated, and only when enforced; `reply.send` and other operations are not | High |
| R4 | The database takes the recorded outcome from the application (minimums are its own) | Medium |
| R5 | A revoked grant leaves an enforced retry waiting until a person stops it | Medium |
| R6 | No retention or erasure of authorization records | Medium |
| R7 | Enforced workflow actions wait for their starter to release them | Medium |
| R8 | No rate limit on approvals, grants or rules | Low |
