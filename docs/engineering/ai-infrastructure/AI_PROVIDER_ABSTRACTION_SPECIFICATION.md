# Provider abstraction

Written 2026-12-22 by the implementing agent. Not independently reviewed.

`Provider { name, capabilities, generate(request, signal) }` (`domain/contract.ts`).
Request: model, system (ours), input (untrusted), output token limit, optional strict schema, optional tools.
Response: `finish` (complete, truncated, refused, schema_failed, other), text, proposed tool calls, usage or null, model, request id.
Errors: one category and no provider text. Only rate_limited, overloaded, unavailable and timeout are transient.

Capabilities declared: text, structured_output, tools. Images, documents and streaming are **unsupported** in every adapter; nothing emulates them.
