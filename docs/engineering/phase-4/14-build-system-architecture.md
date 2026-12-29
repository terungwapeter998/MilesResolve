# Build System Architecture

| Field | Value |
|---|---|
| Document ID | P4-D14 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## What is built

There is no compile step: Node runs TypeScript by type stripping, and `tsc --noEmit` only checks types. The only build output is the npm package of `libs/tenant-context` (`npm pack`, contents restricted by `files: [src, sql]` to 4 files, 4,182 bytes).

## Determinism

| Input | Control |
|---|---|
| Source | Git commit; `.gitattributes` forces LF |
| Dependencies | Lockfile, exact versions; the package itself has none |
| Toolchain | Node 24.19.0 pinned in CI; npm version recorded |
| Timestamps | npm normalises tarball times; file modification times do not matter |
| Network at build time | `npm pack` uses none; `npm ci` fetches only locked, hash-checked packages |

## Reproducibility experiment (2026-12-20, 13:5x UTC-8)

`tools/release/check_pack_reproducible.py` packs the library from the repository and again from a copy at a different path whose file times were set to a year ahead. Result: identical SHA-256 `b548c62736024cf7c2069cd3cc94f950ad83120a89f9733c2abe2addee52ecf6` in the working tree and in a fresh clone of commit `0aaffd2`. Mutation: adding a comment line to one source file in the copy changed the digest, and the script exited 1.

**Classification: BIT-FOR-BIT REPRODUCIBLE for this package, on this machine, with this npm and Node, across path and file-time changes. NOT VERIFIED across operating systems, npm versions or the GitHub runner** (the same script runs in `verify`, so the first CI run will extend this). A first attempt gave a different digest because two `package.json` files had mixed line endings; that is why line endings are controlled.

## Isolation

Untrusted pull-request builds run with read-only token and no secrets. There are no release builds, deployment jobs or infrastructure jobs; when they are created they must be separate workflows on protected refs (doc 18).
