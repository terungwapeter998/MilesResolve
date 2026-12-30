# Phase 12 — Budgets and quotas

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

Per workspace: monthly budget, ceiling per request, concurrent requests, and an optional requests-per-day quota (blank means none).
Checked in the attempt trigger under a per-tenant lock, against settled cost or, while open, the reservation. The reservation is the
byte length sent plus 1,000 tokens at the model's prices, plus the output limit.
Not built: platform, provider, model or per-task budgets; limits from a subscription plan (no entitlement system exists).
The 1,000-token allowance for provider-added text is an assumption to confirm with real requests.
