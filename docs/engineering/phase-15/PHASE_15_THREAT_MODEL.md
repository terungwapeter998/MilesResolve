# Phase 15 — Threat model

Controls are as written; none has been exercised.

| Threat | Control | Residual |
| --- | --- | --- |
| Author approves own policy | database refuses creator or last editor | two colluding people |
| Changing a published policy | text editable only as draft | database superuser |
| Tenant weakens platform rule | most restrictive wins; platform layers refused to tenants | |
| Cross-tenant read or write | forced RLS; platform and maintenance limited by column grants | untested |
| Caller fakes a verified fact | allowed authorities limited; `human_verified` needs a permission | an attester can lie; attestations carry their id |
| Prompt injection alters a decision | no model in evaluation | a policy that accepts `ai_extracted` |
| Code execution through a policy | closed operator set, data only | |
| Resource exhaustion | size and count limits | no rate limit specific to decisions; no cap on policies per decision type |
| Replayed or duplicated request | idempotency key and fingerprint | |
| Forged decision record by a compromised application role | insert guard checks person and policy versions | **outcome is not recomputed by the database** |
| Forged passing test run | approval needs a run for the exact text | **the database trusts the application's `passed`** |
| Backdated activation | publication time floored at now | |
| Erased message survives in a decision | erasure trigger and per-message lock | decisions made without `receiptId` |
| Policy as a data store for secrets | review | no scanner on documents |
| Malicious operator | two operators to publish; `ai.change` record | platform versions need no database-held test evidence |
