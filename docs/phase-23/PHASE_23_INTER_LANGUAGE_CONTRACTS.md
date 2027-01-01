# Phase 23: inter-language contracts

No new language. The boundary is TypeScript to PL/pgSQL:
- compiled steps must satisfy `app.workflow_steps_valid`;
- the validation report carries the content digest and an error count of zero;
- approval parameters are `{ sha256, environment: "production" }`, fingerprinted by Phase 16.

The database suite exercises all three.
