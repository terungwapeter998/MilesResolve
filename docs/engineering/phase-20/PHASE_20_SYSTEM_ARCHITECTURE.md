# Architecture

```
inbound_receipt ─ support.intake_pending ─► support_case ◄─ console ─ modules/support
                                              │ triggers: transitions, service level, escalation, history, event
apps/worker/support.ts ─ support.sweep ───────┤
reply ─► app.operation (approval, send, verification) ─► case_operation
case_history, notes, resolutions, config ─► Phase 19 ledger
```

The console composes `support` and `execution`; neither module imports the other. SQL reads across domains (receipts, identity links, operations, membership) are by id.
