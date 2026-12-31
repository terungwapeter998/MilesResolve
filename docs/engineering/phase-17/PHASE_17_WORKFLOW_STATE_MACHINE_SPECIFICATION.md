# State machine

States: running, waiting_action, waiting_approval, waiting_time, waiting_decision, waiting_signal, waiting_task, waiting_event, waiting_branch, waiting_parallel, needs_attention, succeeded, failed, cancelled. Suspension is a mark beside the state.

| From | To | Condition |
| --- | --- | --- |
| running | waiting_(step kind) | that is the current step |
| running | succeeded | no steps left, or an `end` step |
| waiting | running, a later step | the step's own condition is true in the database |
| waiting_action | needs_attention | outcome unknown |
| any open | failed | runner, or a person as `terminated` |
| any open | cancelled | a person |

Step conditions: timer due; enough approvals and no rejection; action succeeded; latest decision approved; signal present; task done; event about the subject; all of a parallel step's tasks done and signals present. `continue` on a deadline applies to signal, task, event and parallel.

A step moves to the next one, except: a `branch` whose decision matches `when` moves to `to`, and a declined task with `onDeclined` moves there. Both only go forward, so every run ends. An unsettled decision takes neither path.
