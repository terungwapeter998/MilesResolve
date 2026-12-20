# CI/CD Reliability and Performance Standard

| Field | Value |
|---|---|
| Document ID | P4-D36 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## Baseline (measured 2026-12-20; no objectives are invented from it)

| Measurement | Value | Source |
|---|---|---|
| Previous workflow end to end on GitHub (2 jobs) | 12 s (20:47:46Z to 20:47:58Z), success | run 50677988000 |
| `npm run verify` (types, 25 unit, 15 architecture tests, check) | 17.1 s | local Windows workstation |
| RLS suite (47 cases, own PostgreSQL cluster) | 35.7 s | local |
| Signed-context suite (38 cases) | 38.5 s | local |
| History secret scan (291 blobs) | 60.3 s | local; dominated by git process start-up on Windows |
| Python tooling tests (workflow 17+, migration 19, release 15) | about 0.6 s each | local |
| Reproducibility check (two `npm pack`) | 8.6 s | local |
| Flaky tests observed | 1 (fixed) | doc 05 |
| Retry rate, cache hit rate, queue time, deployment failures | not measured | no CI history for the new workflow; no cache; no deployments |

GitHub timings for the rewritten workflow do not exist yet. The local numbers are from one machine and are not CI service levels.

## Objectives (to be proposed after at least 20 CI runs exist)

Measure per run: duration, queue time, failure rate and cause, rerun rate, flaky-test count, evidence artifact present (yes or no). Then the owner sets objectives with the evidence. Meanwhile one rule applies: pipeline speed is never bought by removing a gate or selecting tests, and any parallelism or caching must show it cannot skip a security, dependency or architecture check.

## Failure behaviour (all gates fail closed)

| Failing component | Behaviour | Why safe | Recovery |
|---|---|---|---|
| CI provider unavailable | No check result; the pull request cannot satisfy required checks, so it cannot merge | Missing evidence is not success | Wait or run `npm run verify` and suites locally and record in the PR; merging without checks needs a dated exception (doc 39) |
| Package registry unavailable | `npm ci` fails; build fails | No fallback to an unlocked install | Retry; do not switch registries |
| Dependency or secret scanner unavailable or crashes | Non-zero exit; build fails (observed: the scanner raises outside a git repository) | No pass without a scan | Fix the environment |
| Artifact or registry unavailable | Release delayed, not bypassed | Digest cannot be verified | Wait |
| Signing or attestation service unavailable | No release (no signing exists yet) | Unsigned artifacts are refused for production by RM-07 | Wait; never skip the signature |
| Approval service unavailable | Environment approval cannot be given | n/a yet | Wait |
| Evidence step fails | Run is red (`if-no-files-found: error`) | No success without evidence | Rerun |
| `GITHUB_SHA` missing | Evidence recorder exits 1 | Unattributable evidence is refused | Investigate |
| Job hangs | Killed by `timeout-minutes` | Bounded | Rerun |

An exception never turns a failed gate into a pass; it records who accepted the risk and until when.

## Capacity

CI capacity is separate from tenant capacity. The workload is a handful of short jobs per pull request; GitHub-hosted minutes are the limit and are not measured. Nothing in CI assumes or encodes a tenant count.
