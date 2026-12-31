# Upstream dependency verification

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

Verification was by presence of code and migrations only. No behaviour was verified, so no phase is VERIFIED_IMPLEMENTED.

| Phase | What was seen | Status | Used by Phase 14 |
| --- | --- | --- | --- |
| 0-4 | documents, tooling | UNKNOWN | migration header rules |
| 5 | tenant-context library and SQL | UNKNOWN | signed tenant token, `app.current_tenant()` |
| 6 | identity module and SQL | UNKNOWN | `app.require`, `app.current_principal()` |
| 7 | ownership map, migrations | UNKNOWN | `architecture/data-ownership.json` |
| 8 | events library | UNKNOWN | `events.authenticate_operator` |
| 9 | customer module | UNKNOWN | `decide` (ruleset 1) |
| 10 | interpretation module | UNKNOWN | `scoreForEvaluation` |
| 11 | knowledge module | UNKNOWN | `search` |
| 12 | ai-runtime module | UNKNOWN | providers, redaction, validation, registry, ledger |
| 13 | agent-runtime module | UNKNOWN | `validatePlan`, `TOOLS` |
