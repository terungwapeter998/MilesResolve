# Phase 15 — Failure and recovery

Designed behaviour; **not exercised**.

| Failure | Behaviour | Recovery |
| --- | --- | --- |
| Database unavailable or error mid-request | transaction rolls back; no record; request error | retry with the same idempotency key |
| Timeout after commit | retry returns the stored decision | |
| No policy in force | `POLICY_UNAVAILABLE` | publish one |
| Policy suspended | `POLICY_UNAVAILABLE` | a second person resumes, or publish a replacement |
| Stored document invalid under this engine | `EVALUATION_ERROR` | publish a corrected version |
| Conflicting policies | `POLICY_CONFLICT` | retire or regroup one |
| Fact provider refused (no `customer.read`) | fact missing, never approval | grant or attest |
| Bad policy published | suspend, then publish a corrected version | |

Switching the whole capability off: revoke the `decision_policy.*` and `decision.*` role permissions. Nothing else in the
platform depends on decisions.

Restore: the tables are ordinary tables and come back with the database backup. An engine change that alters results shows
up in replay as "does not reproduce".
