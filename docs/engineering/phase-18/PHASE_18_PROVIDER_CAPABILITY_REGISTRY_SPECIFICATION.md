# Capability registry

`ai.execution_adapter`: name, version, sends idempotency key, status lookup, callback, `verified_against` (nothing, simulator, sandbox, production), limitations. Rows are added by migration and never changed; a new claim is a new adapter or migration.

One row: `signed_https`, verified against **nothing**. Rate limits, regions, error catalogues and compensation support per provider are not modelled, because there is no named provider to describe.
