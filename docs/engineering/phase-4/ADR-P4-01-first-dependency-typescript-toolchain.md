# ADR-P4-01: TypeScript compiler and Node typings as the first dependencies

| Field | Value |
|---|---|
| Decision ID | ADR-P4-01 |
| Status | APPROVED on the owner's instruction of 2026-12-20 ("go ahead with the next increment"), which named `tsc` as the first dependency needing this ADR. Independent review outstanding. |
| Created | 2026-12-20 |
| Closes | E-F07; opens E-F10 policy |

**Context.** The repository has no third-party dependency. Node's type stripping runs `.ts` without checking types (E-F07). Phase 2 FF-11 requires pinned and scanned dependencies; SR-11 treats the first dependency as a supply-chain event.

**Problem.** Type errors are invisible to tests, and the architecture checker needs a real parser, not regular expressions.

**Drivers.** Smallest dependency set; exact pins; integrity records; no install-time code execution; the same versions locally and in CI.

**Alternatives.** (1) Nothing; keep running untyped. (2) Regex import scanning without a parser. (3) TypeScript plus `@types/node` as exact-pinned development dependencies. (4) A larger lint and build toolchain.

**Decision.** Option 3: `typescript` 6.0.3 (the version already validated on the workstation) and `@types/node` 24.x matching the Node major, both `devDependencies`, exact versions, `package-lock.json` committed, installed only with `npm ci --ignore-scripts`. They are build-time tools and ship in no artifact.

**Security.** Registry integrity is recorded in the lockfile (sha512). Install scripts are disabled. CI runs without secrets. `npm audit` result is recorded in doc 43 at each change. Typosquatting and confusion risk is limited by exact names and a lockfile whose diff is reviewed. This is not provenance verification: the registry is trusted for these two packages, and that is an accepted, recorded limit.

**Reliability and cost.** One compile step; no runtime effect. Option 4 rejected as unnecessary.

**Consequences.** Every later dependency needs an entry under the policy in doc 19 before it is added. Dependabot-style updates are manual until configured.

**Migration.** None.

**Verification.** `tsc --noEmit` fails on a seeded type error; `npm ci --ignore-scripts` from a clean checkout reproduces the tree; lockfile and `package.json` agree.
