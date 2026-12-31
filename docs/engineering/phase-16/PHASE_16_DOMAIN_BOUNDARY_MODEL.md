# Domain boundaries

- `modules/authorization/domain`: pure risk, fingerprint and decision logic.
- `modules/authorization/infrastructure`: the only TypeScript that writes `app.authz_*`.
- `modules/authorization` imports no other module.
- The database functions read identity, approval, execution, customer and policy tables. These are read-only dependencies.
- Execution calls one function, `app.authz_action_ready`, when choosing what to send.

Authorization decides and grants. It never sends anything.
