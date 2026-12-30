# Phase 12 — Threat model

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

| Threat | Control | Left over |
|---|---|---|
| Customer text instructs the model | No tools, closed schema, validation, human review | Wording can be steered |
| Tenant reaches another's data or budget | Signed token, forced RLS | Compromise of the signing key |
| Member turns AI on or raises limits | Permission and second factor | A malicious administrator |
| Code sends data to a provider directly | Architecture test | Run-time built address; no egress rule |
| Key leaks | File, never logged, rotation without restart | Host compromise |
| Provider keeps or trains on data | Declared retention is enforced; storage declined in requests | Declaration unverified |
| Provider returns hostile output | Size cap, shape check, no execution | Misleading text |
| Operator publishes a bad model or prompt | Evaluation gate, record, rollback | Single operator |
| Cost exhaustion | Budget, ceiling, quota, concurrency | Platform-wide spend uncapped |
