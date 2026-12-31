# Risk and exception register

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

| # | Risk | Severity | Containment |
| --- | --- | --- | --- |
| R1 | code never compiled or run | high | do not rely on any result before Stage A |
| R2 | evaluation spend ignores platform monthly limits; lost if the process is killed | medium | small `budgetMicros`; reconcile with invoices |
| R3 | read permission not enforced by the database | medium | dedicated evaluation workspace |
| R4 | held-out secrecy is application-level | medium | restrict database access |
| R5 | a runner with `evaluation.run` can write results | medium | separate publisher, which the database requires |
| R6 | judge bias unmeasured | high | judge cannot pass critical or high cases; review them |
| R7 | domain annotators without operator accounts use the console; the screens have never been run | medium | exercise them |
| R8 | no retention purge or erasure for evaluation data | medium | synthetic data only until built |
| R9 | seeds are tiny and written by the implementer | high | independent held-out datasets needed |
| R10 | retrieval fixtures are not versioned with the run | medium | freeze fixtures during comparisons |
| R11 | agent_compose framing differs from production | medium | do not qualify it from these results alone |

No exception has been approved.
