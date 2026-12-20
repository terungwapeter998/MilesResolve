# Engineering Requirements Traceability Matrix

| Field | Value |
|---|---|
| Document ID | P4-D41 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Columns: requirement and source; design (doc); implementation (path); verification (what ran, 2026-12-20); GitHub-verified (has it executed on GitHub); status. The predecessor approval states are in doc 08. "Executed on GitHub" is **No** for everything introduced in this phase, because the rewritten workflow has never run there.

| Requirement | Source | Design | Implementation | Verification (local) | On GitHub | Status |
|---|---|---|---|---|---|---|
| Module imports only through `api/` (FF-01) | Phase 2 15 | 15 | `tools/architecture/check-deps.mjs` | 15 tests, mutations caught | No | VERIFIED on fixtures; 0 product modules |
| No import cycles (FF-02) | Phase 2 15 | 15 | same | same | No | same |
| Intelligence and decision separation (FF-03/04) | Phase 2 15 | 15 | `forbidTransitive` mechanism, empty list | mechanism tested | No | PARTIAL: no module names exist |
| Domain layer free of I/O imports (FF-06) | Phase 2 15 | 15 | same | tested | No | VERIFIED on fixtures |
| Tenant isolation at the database (FF-07, INV-001) | Phase 2 15; Phase 3 | 26 | `run_rls_tests.py` | 47 cases (34 tests, 13 hazards), 0 failed | Yes, previous workflow, run 50677988000 on `c06824c` | VERIFIED on the reference schema only |
| Signed tenant context (ADR-030) | Phase 3 44 | 26 | `libs/tenant-context`, `001_signed_tenant_context.sql` | 25 unit tests; 38 DB cases (36 tests, 2 hazards) | No | VERIFIED locally; E-2 to E-6 not run |
| No secrets in source (FF-10) | Phase 2 15; SEC-F03 | 18 | `security/tools/scan_secrets.py` | history 291 blobs and worktree 218 files, 0 findings | Previous workflow only | VERIFIED (pattern-based) |
| Dependencies pinned and scanned (FF-11) | Phase 2 15 | 19, ADR-P4-01 | lockfile, `.npmrc` | `npm ci` clean; audit 0; lockfile tamper rejected; install script blocked | No | VERIFIED locally; licence policy undecided |
| Workflow least privilege and pinning | Phase 3 SEC-F03 | 18 | `check_workflows.py` (WF-00 to WF-09), workflow | 17 workflow tests; passes the real workflow; failed the old one | No | VERIFIED at file level |
| No skipped tests behind a green run | Law 5 | 16 | `check_no_skips.py` | 5 tests; found and removed a real skip | No | VERIFIED locally |
| Migration safety | Law 11 | 25, 26 | `check_migrations.py` (MG-01 to MG-08) | 19 tests; passes migration 001 | No | VERIFIED on one migration; no runner or ledger |
| Release gate | Law 9 | 31, 32 | `validate_manifest.py` (RM rules) | 15 tests; candidate refused (0 approvals) | No | VERIFIED; no release path exists |
| Reproducible package | Law 3 | 14 | `check_pack_reproducible.py` | identical digest across path and file times; drift detected | No | VERIFIED same machine; cross-environment NOT VERIFIED |
| SBOM of the artifact | Law 8 | 20 | `evidence/sbom-*.cdx.json` | generated in the package directory | No | IMPLEMENTED by hand; no CI generation |
| Provenance, signing | Law 8 | 21, 22 | none | none | No | DESIGNED only |
| Evidence per run | Law 13 | 37 | `record_evidence.py` | 5 tests | No | IMPLEMENTED; never produced on GitHub |
| Protected `main`, reviews, required checks | Law 1, 2 | 11 | none (host setting) | `protected: false` observed | n/a | NOT ENFORCED; owner action |
| Ownership | Law 2 | 12 | `.github/CODEOWNERS` | inspection | No | IMPLEMENTED; code-owner review off |
| Environment separation, deployment authority | Law 9, 10 | 30, 32 | none | none | n/a | DESIGNED; nothing to deploy |
| Rollback and recovery | Law 12 | 34 | none | none | n/a | DESIGNED; NOT VERIFIED |
| Deployment verification, health decision | Law 9 | 33, 35 | none | none | n/a | DESIGNED; NOT VERIFIED |
| Infrastructure as code, configuration, containers | Law 10 | 27, 28, 29 | `.env.example` (names only) | secret scan clean | n/a | DESIGNED; NOT VERIFIED |
| Exceptions expire and have owners | Law 14 | 39 | manifest exception check | tests; mutation caught | No | PARTIAL: only manifest exceptions auto-expire |
| Independent review | Phase 3 Gate 18; Phase 4 Gate 22 | 44 | none | none | n/a | OPEN, REQUIRED BEFORE PRODUCTION |
| Second administrator (SEC-F06) | Phase 3 | 11, 12 | none | none | n/a | OPEN, REQUIRED BEFORE PRODUCTION |
| No arbitrary tenant-count ceiling in tooling | Phase 4 brief | 26, 36 | none in any tool | grep of `tools/`, `security/tests`, workflow for tenant-count constants found none | n/a | VERIFIED by inspection |

Unmapped predecessor items (ADR-008, 014, 015 undecided; legal review of retention; real PgBouncer and performance experiments E-2, E-3) are recorded in docs 08, 42 and the Phase 3 registers, not here.
