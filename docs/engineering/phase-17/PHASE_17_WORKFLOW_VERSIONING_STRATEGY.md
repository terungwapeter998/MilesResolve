# Versioning

A run keeps a copy of its steps. A start uses the newest active version. A draft is released by someone other than its author; a version saved without "draft" is active at once, as before. Retired is final.

**Moving a run** (migration 003): a suspended, open run can be moved to a newer active version by someone with `workflow.operate` and `policy.manage` who neither started the run nor wrote that version. The steps already passed, and the one being waited in, must be identical. The run's existing arguments must fit the new version's action steps exactly. History records the move. A run that undoes another is not moved.
