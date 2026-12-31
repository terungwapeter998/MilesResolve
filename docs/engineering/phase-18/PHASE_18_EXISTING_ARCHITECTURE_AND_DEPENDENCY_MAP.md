# Architecture and dependency map

```
console ──► modules/execution ──► app.operation ◄── modules/approval (approvals)
workflow runner ────────────────► app.operation ◄── Phase 16 gate, Phase 17 hold (database triggers)
worker: send ──► adapter ──► receiver            worker: check ──► adapter status lookup
receiver ──► ingest /callbacks ──► app.operation_callback ──► worker: apply
app.operation ──► app.event (operation.state_changed) ──► Phase 19 (not built)
```

Rules are database triggers, run in name order on `app.operation`: `guard` / `guard_update` (execution 002), `h_intake` / `h_verification` (execution 003), `y_workflow_hold` (workflow 002), `zz_authorization` (authorization 001).
