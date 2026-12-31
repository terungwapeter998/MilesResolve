# Architecture and module boundaries

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

- `modules/evaluation`: `domain` (case contract, checks, metrics, report, gate), `application` (store, run, scenarios), `api`,
  `config` (catalogue, seed datasets). Imports only `libs`.
- `libs/evaluation/sql/001_evaluation.sql`: all persistence.
- `apps/eval-admin`: the only place that joins evaluation to other modules (`adapters.ts`) and the commands (`cli.ts`).
- Shared files touched: `architecture/module-map.json`, `architecture/data-ownership.json`, `db/manifest.txt`,
  `security/tests/rls/schema_files.py`, identity permission catalogue and its parity test, one export (`withMessages`) added to
  `modules/ai-runtime/api/index.ts`.

Evaluation holds no provider credential of its own, decides no policy, authorizes nothing, and has no path to the outbound
action or operation tables.
