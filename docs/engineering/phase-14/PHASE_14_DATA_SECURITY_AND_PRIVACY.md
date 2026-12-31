# Data security and privacy

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

- Forced row security on every table. `mr_app` is confined to its workspace. `mr_platform` and `mr_maintenance` have narrow
  cross-workspace access, to erase content and to read gate evidence (no case content); `mr_maintenance` also reads which
  workspaces have monitoring set.
- Held-out and adversarial content is shown only to holders of `evaluation.held_out` or `evaluation.adjudicate`, never to
  anyone who has written a prompt. Held-out files are imported from outside the repository or from `private-datasets/`.
- Erasing a message erases every case taken from it, with its stored answers, scores and notes.
- Deletion by age: `operator set-retention evaluation <days|off>` empties old draft and deprecated cases, stored outputs and
  annotation notes, and removes old samples. It is off until set. A dataset registered with `retentionDays` has its content
  emptied after that period whether or not the platform period is set, approved versions included. Holds stop both. Results and
  decisions stay; a version with erased cases can no longer be run or reported.
- Writes require a principal and a permission in triggers. Reads are checked by permission in application code only: any
  `mr_app` session in the workspace can select the rows.
- Model outputs of evaluation cases are stored (capped at 16 kB); rejected raw answers are not.
- The ledger (`app.ai_event`) records actions, not case content.
- CLI holds the token signing key, so whoever runs it on that host is trusted as far as the key allows.
- Not built: export control beyond read permission, encryption beyond the database's.
