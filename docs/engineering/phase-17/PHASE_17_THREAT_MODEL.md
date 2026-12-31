# Threats

No control here has been tested.

| Threat | Control | Residual |
| --- | --- | --- |
| Cross-workspace access | forced row-level security, composite keys | untested |
| A person moving a run | only the runner moves it | |
| Starter approving themself | approval guard | task and signal steps are not independent |
| Duplicate start or signal | unique keys | start key is optional for API callers |
| Forged decision facts | Phase 15 attestation rules | a permitted person can assert them |
| Run flooding | 1000 open runs per workspace | no per-workspace fairness in the runner |
| Poison run | backoff, then set aside | |
| Definition tampering | versions never edited | a single author can publish |
| Sensitive data | arguments erasable after the end | task notes and signal notes are not |
