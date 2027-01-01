# API

`apps/console/workspace-routes.ts` is the contract (no OpenAPI, no version prefix, as elsewhere). All need a person's tenant token; database permission; JSON; 409 on stale or refused; existing rate limit.

| Route | Notes |
| --- | --- |
| GET me, home, changes?case | home capped lists |
| POST name, availability, preference | own only |
| GET cases/:id, cases/:id/conversation, cases/:id/summary | conversation records content access |
| POST cases/:id/notes, draft, requests, feedback; requests/:id | |
| GET team, team/:id/cases; POST team/reassign | manage; 50 cases; per-case results |
| GET command?days | manage; 1 to 90 |
| GET, POST reviews; POST reviews/:id | parties only |
| GET, POST settings | write needs configure |

All under `/api/workspace/`. Writes are not idempotent except draft, name, preference and settings; a repeated request or review is refused by a unique rule.
