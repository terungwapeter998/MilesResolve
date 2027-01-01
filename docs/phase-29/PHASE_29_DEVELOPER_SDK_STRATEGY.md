# SDKs

TypeScript only (`sdk/typescript/index.ts`), because the platform's own language can share the signature code. No customer demand is known for others; add them from the OpenAPI description when asked for.

It provides typed calls, pagination, timeouts, cancellation, idempotency keys, errors and webhook verification. It retries nothing. It is not packaged or published.

Example: `new MilesResolve({ apiKey, baseUrl }).createCase("Refund query", yourRequestId)`.
