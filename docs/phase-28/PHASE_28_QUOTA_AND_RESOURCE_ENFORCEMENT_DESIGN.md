# Enforcement by capability

| Capability | At the limit |
|---|---|
| Invite or reactivate a member | refused, existing members unaffected |
| Install a connector | refused, existing keep running |
| AI task | recorded denied `quota_exhausted`; message untouched |
| Inbound message | always accepted |
| Reply sending, workflows | continue; counted; soft limit may be charged |
| Security, erasure, reading, export | never limited |

Modes implemented: hard, soft, and override by grant. Not implemented: warning thresholds, grace quota, rate, concurrency, manual review.
