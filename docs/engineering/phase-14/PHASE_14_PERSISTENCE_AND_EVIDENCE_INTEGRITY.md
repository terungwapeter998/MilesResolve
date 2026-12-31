# Persistence and evidence integrity

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

Migration `libs/evaluation/sql/001_evaluation.sql` (in `db/manifest.txt` and `schema_files.py`).
History tables refuse update and delete by trigger; items change once from `started`; runs cannot be rewritten; report digests
are computed by the database and earlier reports stay. Severity of a result is copied from the case by the database.
Scores and verdicts are computed by the application and trusted as submitted by a principal with `evaluation.run`: such a
person could write false results. A superuser can bypass triggers. Recovery: forward-only; revoke the permissions to disable.
