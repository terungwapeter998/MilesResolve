# Phase 12 — Database and migrations

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

`libs/ai-runtime/sql/001`–`009`, applied in manifest order by the migration runner; each states compatibility and recovery. 005–009
are Phase 12. All expand: no data is removed. Rows in `app` are under forced RLS; `ai` is operator-written.
Current columns, constraints and triggers: `docs/engineering/phase-7/03-data-dictionary.md`, generated from a migrated database.
The migrations load into an empty database; an upgrade of a populated one has not been rehearsed.
