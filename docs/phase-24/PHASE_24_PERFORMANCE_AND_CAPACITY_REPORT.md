# Phase 24: performance

**Nothing was measured**, and no workload target exists. Known limits: placement is serialised per workspace and
processes up to 100 messages per transaction; candidate search scans conversations active in 72 hours; the list
shows 100 and the context 200. Measure placement throughput and lock waits before any busy workspace uses it.
