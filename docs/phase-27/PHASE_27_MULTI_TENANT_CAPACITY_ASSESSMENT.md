# Multi-tenant capacity

**Not tested.** Fairness controls by reading: per-tenant share of each event batch, per-tenant pending cap, workspace AI budgets
and quotas, per-destination pause. Not per tenant: intake in-flight limit, database connections, statement cost, worker time in
continuity, analytics and connector passes (loop over tenants in turn). Scenarios TNF-01..08 cover the tests. No subscription
tiers are assumed; commercial entitlements are Phase 28.
