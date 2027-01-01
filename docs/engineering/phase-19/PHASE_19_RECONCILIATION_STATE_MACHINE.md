# Case states

| From | To | Needs |
| --- | --- | --- |
| detected | investigating, escalated | `evidence.reconcile` |
| investigating | proposed (method and finding), unresolved, escalated | `evidence.reconcile` |
| escalated | investigating, unresolved | `evidence.reconcile` |
| proposed | resolved | `evidence.govern`, not the proposer |
| proposed | investigating | `evidence.reconcile` |
| resolved | closed | `evidence.reconcile` |
| unresolved | investigating, closed | `evidence.reconcile` |

Enforced by `ledger.discrepancy_guard`; every change is itself evidence. The mandate's classifying and evidence-collection states are folded into investigating.
