# Observability and operations

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

What exists: the worker's delivery logs and backlog metrics; correlation and causation from receipt to events; decisions, merges and access records to query.
The worker publishes `mr_identity_decisions{kind}` (last 15 minutes), `mr_identity_open_candidates{kind}`, `mr_identity_merges{kind}` and `mr_identity_erasures{kind}` (last hour), counts only; alert rules are in `deploy/alerts.yml`, with untuned thresholds.
**Not built:** metrics for denials or context latency.
```sql
SELECT outcome, count(*) FROM app.identity_decision WHERE at > now() - interval '1 day' GROUP BY outcome;
SELECT count(*) FROM app.duplicate_candidate WHERE state = 'open';
```
Start-up per tenant: assign roles; register each intake connection as a source (`system = 'connection'`, `account` = connection id), authoritative only for a trusted system. Without that, nothing resolves.
