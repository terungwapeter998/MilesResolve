# Risks and deferred decisions

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

| Id | Item | Severity (developer view) |
|---|---|---|
| P9-R1 | Final code not fully tested (testing paused) | High until run |
| P9-R2 | Authoritative source compromise | High |
| P9-R3 | Erasure and retention are untested and destroy data | High until run |
| P9-R4 | Reads are permission-checked in application code only | Medium |
| P9-R5 | Console tried in Chrome only with a stand-in identity provider; no automated browser tests | Medium |
| P9-R6 | No real source connected; rules unproven on real data | Medium |
| P9-R7 | No performance figures; alert thresholds untuned | Medium |
| P9-R8 | A reassignment has no undo | Low |
| P9-R9 | Phases 5 to 9 unmerged and unreviewed; containers never built | Medium |

Owner decisions: which systems are authoritative; retention and erasure scope; whether organisations are needed at launch.
Deferred: provider adapters, probabilistic matching, batch duplicate scan, export and consent, AI.
