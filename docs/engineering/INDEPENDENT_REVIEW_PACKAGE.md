# Independent review package

For a reviewer who did not write the code. Every item below was written by an AI engineering agent. Migration headers that say
"independent review pending" mean exactly that. Newer work (commits from `70af903` on, and the changes made with this document)
has been neither run nor compiled: treat it as unverified.

## What to examine, in order

| # | Area | Files | Questions to answer |
|---|---|---|---|
| 1 | Tenant isolation | every `libs/*/sql/*.sql`; `libs/tenant-context` | Does every tenant table force row security? Which policies use `USING (true)`, for which role, and why? Any `SECURITY DEFINER`? |
| 2 | Signed tenant context and keys | `libs/tenant-context/sql`, `tools/db/provision.py`, `tools/db/rotate_key.py` | Can a runtime role name a tenant or person it was not given? |
| 3 | Identity, sessions, privileged access | `modules/identity-access`, `libs/identity/sql`, `apps/identity-admin`, `apps/console/identity-routes.ts` | Step-up, revocation in flight, break-glass, service credentials, token replay |
| 4 | Intake | `modules/interaction`, `apps/ingest` | Signature checks, replay, limits, quarantine, what is logged |
| 5 | Customer identity, erasure, export | `modules/customer`, `libs/customer/sql`, `exported` in `apps/console/api.ts` | Wrong merges; is anything about a person missed by export or erasure? |
| 6 | Retention | `libs/retention` | The append-only guards now have one exception. Can any role but `mr_maintenance` remove a row, or remove one before its period or under hold? Does removing events or sessions break anything that reads them? |
| 7 | AI gateway | `modules/ai-runtime`, `libs/ai-runtime/sql`, `apps/worker/ai.ts`, `apps/ai-admin` | What leaves the platform, to whom, under whose setting; budgets; unknown outcomes; evaluation gates |
| 8 | Agent runtime | `modules/agent-runtime`, `libs/agent-runtime/sql`, `apps/worker/agent.ts` | Prompt injection through messages and documents; tool eligibility; containment |
| 9 | Outbound actions | `modules/policy`, `modules/approval`, `modules/execution`, their SQL | Separation of duties; content binding; double send; server-side request forgery |
| 10 | Knowledge and language search | `modules/knowledge`, `libs/knowledge/sql` | Can a withdrawn or internal passage be served? Does a language setting change what is visible? |
| 11 | Console and browser | `apps/console` | Authorization on every route, content security policy, output escaping, error text |
| 12 | Deployment and supply chain | `deploy/`, `.github/`, `tools/release`, `tools/github`, `package-lock.json` | Secrets handling, image pinning (tags only), workflow permissions, backup protection |

Design, threat models and earlier findings: `docs/engineering/phase-4` to `phase-13` and `docs/engineering/ai-infrastructure`.

## What to run

`npm ci && npm run verify`; each `security/tests/rls/run_*.py` against PostgreSQL 16; the Python checks listed in
`.github/workflows/security.yml`; `tools/identity/keycloak/e2e.mjs` (needs Docker); the deployment in `deploy/README.md`, including
a backup followed by a restore. Retention, language search, export paging and the deployment additions have no tests.

## Decisions only the owner can make

Retention periods; knowledge languages; provider keys, contracts, prices and the data each provider may receive; service-level
targets for the alert thresholds; a second person for approvals; image digests; who performs this review.

## Recording the result

For each area: reviewer, date, commit reviewed, findings with severity, and whether each is fixed or accepted by the owner.
