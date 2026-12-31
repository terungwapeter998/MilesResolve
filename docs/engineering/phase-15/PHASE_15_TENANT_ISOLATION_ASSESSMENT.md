# Phase 15 — Tenant isolation

Assessed by reading; **not tested**.

- Four `app` tables: RLS enabled and forced, `tenant_isolation` for `mr_app` on read and write, PUBLIC revoked.
- The tenant comes from the session (`app.current_tenant()`), never from the request body.
- Advisory locks are keyed by tenant.
- Exception: `mr_platform` and `mr_maintenance` have a policy `USING (true)` on `app.decision_record`, needed because they
  erase messages. Grants limit them to `tenant_id`, `receipt_id` and emptying `facts`; maintenance also reads `outcome` and
  `evaluated_at` for counts.
- Since 004, maintenance may also delete records past the retention period, read duration and missing-fact counts, and
  count policy events and simulations across workspaces (`USING (true)`, column grants).
- Platform policies are readable by every tenant, including their text and test cases. They must hold nothing confidential.
- Metrics carry outcome labels only, no tenant.
- Another tenant's policy or decision id reads as "not found".

To verify: the cross-tenant cases in `PHASE_15_ADVERSARIAL_TEST_CATALOG.md`.
