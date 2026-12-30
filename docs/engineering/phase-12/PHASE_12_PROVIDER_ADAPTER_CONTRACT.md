# Phase 12 — Adapter contract

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

`generate(request, signal) -> response` (`domain/contract.ts`). Request: model, system (ours), input (untrusted), output limit,
optional schema. Response: finish (complete, truncated, refused, schema_failed, other), text, tool calls (never executed), usage or
null, model, request id. Errors: `ProviderError` with authentication, permission, billing, invalid_request, too_large,
rate_limited, overloaded, unavailable, timeout or malformed_response; never the provider's message. An adapter must not retry,
follow redirects, log content or read more than 1 MB.
