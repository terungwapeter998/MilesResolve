# Repository forensics

Branch `phase-11-knowledge`; last commit `8235f44` (Phase 18). Phases 19 and 20 are uncommitted in the working tree, with untracked `.claude/`, `CLAUDE.md`, `graphify-out/`. Nothing was discarded. Targeted reading only; **nothing compiled, run or applied**, by the owner's instruction.

- TypeScript modular monolith; PostgreSQL holds the rules; console is one HTTP handler with fixed routes and plain browser scripts.
- Sign-in by OIDC session; each request carries a short tenant token.
- No frontend framework, realtime channel, entitlement system, people's names, or screen tests.
- Found while reading: support setup tables lacked a read-permission check (fixed here).
