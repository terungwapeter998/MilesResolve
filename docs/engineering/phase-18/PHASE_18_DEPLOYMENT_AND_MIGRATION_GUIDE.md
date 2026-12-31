# Deployment

Do not deploy before the migrations have been applied and `action_check.mjs` has passed on a disposable database.

1. Stop the worker. Apply `workflow/003`, then `execution/003`. Deploy worker, console and intake together: the new code needs the new columns.
2. Existing endpoints keep `verify = none` and behave as before.
3. To verify one: put the callback secret in the intake's secret directory under its reference, then `set-operation-verification`.
4. The worker needs `MR_ACTION_SECRETS_DIR` for lookups. The receiver must implement the contract.
5. Turn on a duplicate window only where identical requests are never legitimate.

Back out: set `verify` to `none`; disable a type to stop its sends. The migration itself is forward only.
