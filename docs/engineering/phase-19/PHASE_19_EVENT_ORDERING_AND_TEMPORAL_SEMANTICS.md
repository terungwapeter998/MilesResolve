# Time and order

- `occurred`: the source row's time on insert; on a change, the database clock at capture.
- `captured`: database clock at capture. `sealed`: database clock when chained.
- Provider timestamps are not taken; no source clock other than the database's is trusted.

Timelines are shown in sealing order and say so. That is the chain's order, not proof of which event happened first. Records that arrive after a terminal state are simply later records.
