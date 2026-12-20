# Toolchain and Build Environment Inventory

| Field | Value |
|---|---|
| Document ID | P4-D03 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

| Tool | Local (observed 2026-12-20) | CI (workflow) | Drift and control |
|---|---|---|---|
| Operating system | Windows 11 | `ubuntu-24.04` hosted image, image version recorded in `evidence.json` | Different OS. The Phase 3 suite ran green on the runner (run 50677988000); Phase 4 jobs have not run |
| Node.js | 24.19.0 | 24.19.0 (SHA-pinned `setup-node` v6.5.0) | Pinned. `engines.node >= 24` is declared; only 24.19.0 has been tested |
| npm | 11.17.0 | bundled with Node 24.19.0 (version recorded, not pinned separately) | Lockfile format dependent; recorded in evidence |
| TypeScript | 6.0.3 | 6.0.3 via lockfile | Exact pin |
| `@types/node` | 24.19.5 | same | Exact pin |
| Python | 3.12.10 | runner `python3` (3.12 expected; not pinned, version printed) | Tools use only the standard library |
| PostgreSQL | 16 binaries (client 16.6) | runner PostgreSQL under `/usr/lib/postgresql`; 16.x expected | The 47-case suite is green on the runner. `pgcrypto` for the 38-case suite is unverified (E-F18) |
| Git | 2.55.0 | runner Git | n/a |
| Docker | 29.6.1 (daemon off) | not used | No container artifacts |
| Trivy | 0.70.0 installed | not used | Not needed: no image or IaC exists. Candidate for the first container |
| pnpm, gh | installed, unused / gh unauthenticated | not used | Package manager is npm only; do not mix |

## Supported baseline (proposal)

Node 24.19.0, npm 11.17.0, Python 3.12, PostgreSQL 16, Git with `.gitattributes` honoured. Changing any needs the same evidence as a dependency change: lockfile or version file diff, full suite run, note in the PR.

## Bootstrap (clean machine to green)

1. Install Node 24.19.0, Python 3.12, PostgreSQL 16 server binaries (the suites start a throwaway cluster on `127.0.0.1` and need no running service), Git.
2. `git clone` and `npm ci --ignore-scripts`.
3. `npm run verify` then `npm run verify:py`; `python -m unittest discover -s tools/<x>/tests` for ci, migrations, release.
4. `python security/tests/rls/run_rls_tests.py` and `run_signed_context_tests.py`; `python security/tools/scan_secrets.py`.
5. Local secrets: none needed. For ADR-030 keys use `.env.local` (gitignored), `openssl rand -hex 32` (46 D-2). No production credential is ever required locally.

Verified: steps 2 to 4 pass from a fresh clone of commit `0aaffd2` on the workstation (43). Not verified: a second machine, or a machine without PostgreSQL.
