# Evaluation governance

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

Permissions: `evaluation.read`, `.annotate`, `.adjudicate`, `.approve`, `.run`, `.publish`. Roles: `evaluation_author`
(read, annotate, run), `evaluation_lead` (read, adjudicate, approve, publish); `tenant_admin` has all.

Enforced by database triggers:
- a version is approved by someone other than its creator, and then never changed (only deprecated);
- an adjudicator did not annotate that case;
- a baseline is approved by someone other than the run's requester, from a complete run with no pending or critical result;
- PASS is refused for incomplete, unreviewed, critically failed, development-data or self-decided runs.

Run states: scheduled, running, completed, partially_completed, failed, cancelled. `completed`, `failed` and `cancelled` are
final. Of the brief's other states, validation, approval, review and adjudication are properties of versions and items.

`requires_mfa` is false for these permissions; the CLI requires a live second-factor operator session for every database command.
