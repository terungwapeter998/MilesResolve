# Repository Topology and Ownership Map

| Field | Value |
|---|---|
| Document ID | P4-D02 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## Topology (observed at `0aaffd2`)

One repository, one default branch, no workspaces. It is not a monorepo of applications yet: it holds governance, verification tooling, and one library.

| Path | Contents | Domain and owner | Reviewed via |
|---|---|---|---|
| `docs/phase-0` to `docs/phase-2` | Approved programme, constitution, architecture | Programme governance; Project Owner | CODEOWNERS `*` |
| `docs/security/phase-3` | Phase 3 security architecture, decisions 44 to 47 | Security architecture; Project Owner | `/docs/security/` |
| `docs/engineering/phase-4` | This phase, plus `evidence/` | Engineering platform; Project Owner | `*` |
| `libs/tenant-context` | Token library (`src`), unit tests, migration `sql/001` | Tenant context (INV-001, ADR-030); Project Owner | `/libs/` |
| `security/tests/rls`, `security/tools` | Database isolation suites, secret scanner | Security verification; Project Owner | `/security/` |
| `tools/architecture`, `tools/ci`, `tools/migrations`, `tools/release` | Fitness checker, workflow linter, evidence recorder, migration linter, manifest validator | Engineering platform; Project Owner | `/tools/` |
| `architecture/module-map.json` | Module registry for the checker (empty) | Architecture; Project Owner | `/architecture/` |
| `.github/` | Workflow, CODEOWNERS, PR template | Engineering platform; Project Owner | `/.github/` |
| root | `package.json`, lockfile, `tsconfig.json`, `.npmrc`, `.gitattributes`, `.editorconfig` | Engineering platform | explicit entries |

Single owner: every path maps to the same person, so ownership is documented but provides no separation of duties (SEC-F06). `modules/` (the Phase 2 modular monolith) does not exist.

## Coupling and duplication

- `security/tests/rls/mint_token.mjs` imports `libs/tenant-context/src/token.ts` on purpose, so database tests exercise the real minter. This is the only cross-directory code import and goes from a test into a library. No circular references exist.
- Build logic: no duplication (there is one `package.json` script table and one workflow). Python tools are standard library only; Node tools use the single pinned TypeScript dependency.
- Generated files: none committed except SBOM and manifest examples under `evidence/`.

## Decision

Keep the single repository. No monorepo or polyrepo change is justified until at least one application module exists (ADR-001 approves a modular monolith, which fits one repository). Revisit when Program II creates `modules/`.
