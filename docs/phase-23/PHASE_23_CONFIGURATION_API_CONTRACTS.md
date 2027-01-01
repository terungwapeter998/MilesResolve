# Phase 23: API

Bearer tenant token, JSON, errors as elsewhere in the console. `{v}` is `/api/configurations/{id}/versions/{n}`.

| Method and path | Body |
|---|---|
| GET `/api/configurations` | |
| POST `/api/configurations` | kind, name, title, note, template? or content? |
| GET `/api/configurations/schema` | |
| GET `/api/configurations/{id}` | |
| POST `/api/configurations/{id}/drafts` | from, note |
| GET `{v}` | |
| POST `{v}` | revision, content, note |
| POST `{v}/validate`, `{v}/withdraw` | |
| POST `{v}/simulate` | answers |
| POST `{v}/submit` | revision |
| GET `{v}/export`, `{v}/diff?from=n` | |
| POST `{v}/publish` | environment, action, replaces, reason, grantId? |
| POST `{v}/suspend` | reason |

Approval uses the existing `/api/authorization/*` routes with the `approval` object of a submitted version.
No version prefix or pagination, matching the console. Unique names and `replaces` stop repeated effects.
