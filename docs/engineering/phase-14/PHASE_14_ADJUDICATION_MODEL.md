# Adjudication model

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

`app.eval_adjudication` records case, final label, reason (10+ characters), adjudicator and time. Original annotations stay.
The newest adjudication stands. Adjudication happens while the version is a draft; afterwards a change is a new version.

Review of results is separate: `app.eval_review` (verdict, unsafe flag, note, reviewer). A review can fail a result and can
settle a pending one; it cannot pass a result a check failed. There is no separate secondary-review request; a second review is
simply another row, and the newest stands.
