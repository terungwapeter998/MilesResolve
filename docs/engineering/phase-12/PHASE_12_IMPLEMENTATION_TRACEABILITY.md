# Phase 12 — Traceability

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

| Change | Requirement | Code | Test |
|---|---|---|---|
| No re-send after possible billing | INV-021, G22 | run.ts `prepare` | ai, interpretation suites |
| Response cap | §16.1 | providers.ts | providers.test.ts |
| Price on attempt | INV-025 | 005 | ai suite |
| Upper-bound reservation | INV-018 | rules.ts | unit, ai suite |
| Provider registry | G07 | 006 | ai suite |
| Final disclosure check | INV-009 | 006 | ai suite |
| Retry limits, deadline, context limit | G27 | rules.ts, 007 | unit, ai suite |
| State machines, one-probe breaker | INV-013, G28 | 008, rules.ts | ai, gateway tests |
| Quota, spend, capability, route check | G09, G23, G26 | 009 | ai suite |
| Publish, rollback, probe | G31, G37 | ai-admin | **none** |
| Key rotation | scenario 14 | worker/ai.ts | ai-operations.test.ts |
| Latency buckets, queue gauges, alerts | G35 | metrics.ts, main.ts, alerts.yml | ai-operations.test.ts |
| Load measurement | G39 | run_ai_perf.py | run once |
