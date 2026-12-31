# Production quality monitoring

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.


Signals are rates read from records that already exist, per capability, language and model: drafts rejected, tasks failed,
model requests failed, interpretations corrected or sent to review, agent runs handed off or failed, and the share of each
language and intent. `apps/shared/quality.ts` joins them through each module's API. Only ids and codes are read; no message,
draft or answer. The newest 20,000 records of each kind in the window are counted.

A workspace sets the window, the smallest sample to judge and the change that counts (`app.eval_monitoring`). There are no
defaults: until then nothing is judged. A baseline is taken from a window by someone with `evaluation.publish`. A signal is
`changed` when its rate differs from the latest baseline by more than the set amount. A change is a reason to look, not proof
that a model got worse; there is no statistical test beyond the sample floor and the shown intervals.

Sampling is off unless a workspace switches it on with a number per day. The worker picks records at random, hourly, and keeps
references only; a person with `evaluation.annotate` marks each correct, wrong, unsafe or cannot tell. Turning a sample into a
dataset case is still manual and needs redaction; a case from production must name its message, so that erasing the message
erases the case.

Shown in the console under Quality. The worker publishes `mr_ai_quality_changed` (see `deploy/alerts.yml`).
Not covered: cost and latency signals, knowledge-gap signals, channel distribution, automatic re-evaluation, owners.
