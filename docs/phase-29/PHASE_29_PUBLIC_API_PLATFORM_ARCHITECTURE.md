# Public API

A separate process (`apps/api`), off unless started with `--profile api`.

| Method and path | Scope |
|---|---|
| GET /v1/cases, /v1/cases/{id} | cases.read |
| POST /v1/cases, /v1/cases/{id}/notes | cases.write |
| GET /v1/openapi.json | none |

Order: address limit, key, endpoint, per-client limit, scope, then the route inside the workspace's transaction as the client's service account. Writes require `Idempotency-Key`, claimed, performed and completed in one transaction. Responses list their fields explicitly. Errors: `{error: {code, message, requestId}}`.

The route table is the source of the OpenAPI description; response schemas are not yet described. Requests are metered as `api_requests` (never refused by plan) and logged without bodies for 30 days.
