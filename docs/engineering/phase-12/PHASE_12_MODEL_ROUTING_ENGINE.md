# Phase 12 — Routing engine

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

Exclusion reasons: ai_disabled, not_active, provider_disabled, not_evaluated, unsupported, unpriced, too_large,
provider_not_configured, provider_not_allowed, data_too_sensitive, retention, region. The decision, reasons, classification, route
and prompt versions are stored on the task. Database re-check before each attempt covers enablement, provider and model state,
tenant provider list, retention, region, class, budget, quota and concurrency.
