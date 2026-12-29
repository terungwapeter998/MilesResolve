# MilesResolve

MilesResolve is an AI-powered enterprise customer operations and resolution platform by Miles Platforms Group, **in development**. Parts of it are built and tested locally; nothing is released or deployed.

It is intended to automate customer interactions, investigate issues, recommend resolutions and execute authorized business workflows, with policy enforcement, human oversight, auditability and outcome verification.

## Status

| Work | State |
|---|---|
| Phase 0, establishment | Approved |
| Phase 1, constitution and requirements | Approved; independent review outstanding |
| Phase 2, architecture | Approved; independent review outstanding |
| Phase 3, security architecture | Approved by the owner 2026-12-28, disposition C (foundation not established) unchanged; independent review outstanding; see [the final report](docs/security/phase-3/43-phase-3-final-security-assurance-report.md) |
| Phases 4 to 9 | Code and documents in the repository; see each phase's own report under [docs/engineering/](docs/engineering/) for its gate results. No independent review |
| Phase 10, interpretation | First slice built; the phase is BLOCKED, and no real model has been run ([report](docs/engineering/phase-10/PHASE_10_SLICE_1_REPORT.md)) |

## What exists

| Part | Where |
|---|---|
| Tenant isolation, identity and authorization, enforced in PostgreSQL | `libs/`, `modules/identity-access` |
| Signed webhook and forwarded-email intake, event delivery | `apps/ingest`, `apps/worker`, `modules/interaction`, `libs/events` |
| Customer identity, review and erasure, with a web console | `modules/customer`, `apps/console` |
| AI gateway (off by default) and message interpretation | `modules/ai-runtime`, `modules/interpretation`, `apps/ai-admin` |

Running it: [deploy/README.md](deploy/README.md). The container files have never been built.

Checks: `npm ci --ignore-scripts && npm run verify`; the database suites are `security/tests/rls/run_*_tests.py` and need PostgreSQL.

Documents are in [docs/](docs/). Start with the [architecture completion report](docs/phase-2/23-completion-report.md).
