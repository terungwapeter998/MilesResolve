# Phases 15, 16 and 17

- **15:** actions use the workspace rule and `app.operation_refusals`, at request and again at send. The Phase 15 decision engine is not consulted per action; a workflow can wait or branch on its decisions.
- **16:** where `action.execute` is enforced, a single-use grant bound to the arguments digest is required. Where not, approvals and the new permission check apply.
- **17:** the runner treats `accepted` as in flight, advances only on `succeeded`, fails the step on `failed`, and raises `needs_attention` on `unknown` or deadline. Suspension holds unsent actions.

None of this integration has been run.
