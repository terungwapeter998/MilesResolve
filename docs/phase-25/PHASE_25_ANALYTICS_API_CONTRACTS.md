# Phase 25: API

People only; system tokens are refused. JSON. Errors: 400 bad value or refused request, 403 permission.
Dates are ISO strings; the workspace is never taken from the request.

| Method and path (`/api/analytics…`) | Body or query → result |
|---|---|
| GET `` | catalogue |
| POST `/query`, `/records` | metric, from, to, bucket, by, timezone → points with sources; record ids |
| POST `/export`, `/file` | same, and format csv, xlsx or pdf → file (base64 for `/file`) |
| POST `/enabled` | enabled |
| GET, POST `/costs`; POST `/costs/{id}/void` | cost entries |
| GET, POST `/reports` | name, items[metric, by, bucket], days, timezone, cadence, hour |
| POST `/reports/{id}/active`, `/reports/{id}/file`, `/runs/{id}/file` | active; format |
| GET, POST `/experiments`; POST `/experiments/{id}/state` | definition; approved, running, stopped with reason |
| GET `/arms` | instruction per open case |
| POST `/compare` | metric, by, treated, other, changedAt, days |
| POST `/forecast`; GET `/forecasts` | metric; past accuracy |
| GET `/savings?days=`; POST `/baselines` | estimate; assumption |

The API is the console's own: not versioned, no public key access, no events published.
Operator CLI: `analytics [days]`, `analytics-usage [days]`, `analytics-health`.
