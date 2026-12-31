# Upstream dependencies

By reading only; none verified by a test run.

| Dependency | Used for |
| --- | --- |
| Phase 5, 6 | Row-level security, `app.require`, principals |
| Phase 15 | `app.decision_record` with subject type `workflow_run` |
| Phase 16 | The authorization gate on actions; written one day earlier and never run |
| Execution and approval | Actions, their states and approvals |

Phases 0 to 4, 7 and 9 to 14 were not re-assessed. Phase 8's event tables are used for publishing and for event steps.
