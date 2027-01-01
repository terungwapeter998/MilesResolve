# Classification

| Class | Sensitivity | Sources |
| --- | --- | --- |
| execution | confidential | actions, attempts, provider reports |
| approval, authorization | restricted | approvals, votes, decisions, grants |
| policy | confidential | rule checks, decision records |
| workflow | internal | runs, history, tasks, signals |
| ai | confidential | tasks, model attempts, agents, tools |
| access | restricted | reads of customer and message content, evidence reading and export |
| security, governance | restricted | security events, operator changes, ledger's own acts |

All classes need `evidence.read` to read and `evidence.export` to export; sensitivity does not yet change access. Retention is per class per workspace; nothing expires until someone sets it. Telemetry is not captured.
