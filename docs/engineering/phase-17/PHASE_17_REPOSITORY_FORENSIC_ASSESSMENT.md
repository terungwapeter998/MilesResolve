# Repository forensic assessment

Read from source at commit 8067fdb. **No baseline tests were run** (the owner asked for code only). Branch `phase-11-knowledge`; untracked `.claude/`, `CLAUDE.md`, `graphify-out/` left alone.

A workflow engine already existed: versioned definitions (1 to 20 steps: action, approval, wait), runs held as a database state machine, history, a background runner, a platform switch (off by default), cancellation and argument erasure. Phase 17 extends it instead of replacing it.

Missing before this phase: waiting for decisions, signals and tasks; suspension, termination, deadlines, start keys, draft versions; handling of a run that keeps failing to move; undoing completed work.
