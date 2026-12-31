# API

All under `/api/authorization`, with the workspace token. Principal and workspace come from the token only.

| Route | Needs |
| --- | --- |
| GET operations | signed in |
| GET/POST decisions, GET decisions/:id | authorization.request; others' need authorization.read |
| POST decisions/:id/approval, /grant | authorization.request, own decision |
| GET requests, grants, rules | authorization.read |
| POST requests/:id/claim, approved, rejected, revoked | authorization.approve, second factor |
| POST requests/:id/cancel | the requester |
| POST grants/:id/revoke | holder, or authorization.administer |
| POST rules | authorization.administer |

Errors: 400 malformed, 403 not allowed, 409 state or key conflict, 429 too many decisions. Decisions are idempotent by key. No operator command was added.
