# Framework

Module `modules/integration`: `domain/connector.ts` (manifest, validation, host), `domain/providers.ts` (adapters), `domain/records.ts` (mapping, faults, backoff), `infrastructure/` (store, runner, webhook). A new provider is one entry in `providers`, one row in `integration.connector` by migration, and tests.
