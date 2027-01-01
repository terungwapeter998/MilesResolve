# Risks

| ID | Risk | Severity |
| --- | --- | --- |
| R1 | Nothing compiled, applied or run | Critical |
| R2 | A capture fault blocks actions, approvals, workflows, AI, sign-in events | Critical until tested |
| R3 | SQL and TypeScript encodings may disagree: every record would fail | High until tested |
| R4 | Anchors and key on the database host | High |
| R5 | Unsealed and unanchored windows | High |
| R6 | Gap detection covers actions only | High |
| R7 | Restore leaves sequence reuse unresolved | High |
| R8 | Maintenance login reads all evidence | Medium |
| R9 | Unbounded growth and full rescans | Medium |
| R10 | One officer can set retention and erase | Medium |
| R11 | Sources listed in the gap register not captured | Medium |
| R12 | No independent review | High |
