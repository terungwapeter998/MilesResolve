# Phase 12 — Performance and capacity

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

`security/tests/rls/run_ai_perf.py`, one run, 2026-12-30: Windows 11 laptop, 8 CPUs, throwaway database on the same machine,
provider answering at once.

| Tasks | Workers | All succeeded | Total | Throughput | Time per task p50 / p95 / p99 |
|---|---|---|---|---|---|
| 100 | 2 | yes | 5.5 s | 18 per second | 101 / 151 / 506 ms |

This is gateway and database time only. It is one short run on a development machine with one workspace: **not** a capacity
figure or a service level. Not measured: real provider latency, memory, large backlogs, many workspaces, several processes,
behaviour at database saturation.
