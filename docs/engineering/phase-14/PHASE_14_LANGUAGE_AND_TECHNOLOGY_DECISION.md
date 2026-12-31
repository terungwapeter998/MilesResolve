# Language and technology decision

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

| Choice | Decision | Why | Rejected |
| --- | --- | --- | --- |
| Language | TypeScript, as the rest | capabilities to measure are TypeScript; same redaction and validation code is reused | Python harness: would duplicate framing and validation and drift from production |
| Storage | PostgreSQL tables with row security | tenant isolation, triggers, ledger already exist | files or a second database: no isolation or history rules |
| Statistics | about 150 lines in `domain/metrics.ts` | formulas needed are small; no new dependency allowed | a statistics library |
| Orchestration | in-process worker pool, run rows as the queue | runs are operator-started and bounded | a queue service |
| Model access | Phase 12 provider adapters, as `ai-admin evaluate` does | no second gateway | direct SDKs, external evaluation frameworks |
| Interface | CLI (`apps/eval-admin`) | matches `ai-admin`; no dashboard required | web UI (not built) |

Cost: the statistics are unverified until the owner checks them against independent reference values.
