# Phase 12 — Module boundaries

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

`ai-runtime` imports no other module; the worker and console connect it to knowledge, interpretation, interaction and the agent.
Enforced by `check:arch` (module map) and `tools/architecture/test/ai-gateway.test.mjs` (only the adapters may name a provider host;
only the worker and operator tool may build a provider). An address assembled at run time would pass the second check; host network
egress rules would close that and are a deployment item.
