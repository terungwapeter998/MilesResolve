# Architecture Fitness Enforcement

| Field | Value |
|---|---|
| Document ID | P4-D15 |
| Status | PROPOSED |
| Created | 2026-12-20 |
| Implements | Phase 2 FF-01 to FF-04, FF-06; mechanism for later rules |

## Mechanism

`tools/architecture/check-deps.mjs` reads `architecture/module-map.json` and parses every source file under `modules/<name>/` with the TypeScript parser (a pinned dev dependency, ADR-P4-01). It inspects real `import`, `export ... from`, `import x = require`, `require()` and `import()` forms. Comments and strings are not imports. Run: `npm run check:arch` (exit 1 on a violation, exit 2 if the map is missing or invalid). Tests: `npm run test:arch`.

| Rule | Detection | Failure |
|---|---|---|
| FF-01 | A relative import into another module that is not in the `allow` list, or that does not go through `<module>/api/`; a relative import leaving the module for anything that is neither a module api nor a `shared` path | Fail build |
| FF-02 | Strongly connected components of size above one in the actual import graph | Fail build |
| FF-03, FF-04 | `forbidTransitive` entries: a path in the actual import graph from one module to another | Fail build |
| FF-06 | In `modules/<name>/domain/`, a bare import matching `domainForbidden` (for example `node:fs`, `pg`, `@nestjs/*`) | Fail build |
| FF-00 | Anything the checker cannot analyse: non-literal `import()` or `require()`, a syntax error, an unregistered directory under `modules/`, a module importing an unregistered module | Fail build (fail closed) |

A configuration that lists an unknown module is rejected, not ignored.

## Owner, exceptions, scope

Owner: Project Owner. An exception is a time-limited entry under doc 39 with expiry (default 30 days, maximum 90 per Phase 3 policy); there is no ignore-comment syntax in the checker, deliberately. The module map is under CODEOWNERS.

## Limits (stated, not hidden)

- **No modules exist, so on the real repository the checker verifies nothing.** Its value so far is that the mechanism is tested on fixtures and by mutation. The module map must be populated when Program II registers modules; an empty map passing is not assurance.
- `forbidTransitive` is empty in the real map because the Phase 2 module names for INV-003 (intelligence versus decision and execution) are not yet registered as code modules. Until they are, FF-03 and FF-04 are not enforced on the product.
- Only relative imports are resolved. Path aliases and package workspaces are not supported; an alias import is treated as a third-party import and would not be caught. Do not introduce aliases without extending the checker and its tests.
- FF-05 (SQL touches only the owning schema), FF-07 to FF-09 and FF-12 belong to Program II and are not covered.
