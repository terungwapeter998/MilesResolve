# Phase 12 — Failure semantics

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

| Category | May have run | Charged to budget | Retried |
|---|---|---|---|
| rate_limited, overloaded | no | no | yes: once more, then next model |
| authentication, permission, billing, invalid_request, too_large | no | no | no |
| timeout, unavailable, malformed_response | yes | worst case, marked estimated | no |
| answer truncated, refused, invalid | ran | reported usage | no |
| worker stopped | unknown | reservation | no |

A connection that failed before anything left is also reported `unavailable` and charged: conservative, and it can overstate spend.
