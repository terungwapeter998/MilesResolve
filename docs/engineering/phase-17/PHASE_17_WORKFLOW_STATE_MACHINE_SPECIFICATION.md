# State machine

States: running, waiting_action, waiting_approval, waiting_time, waiting_decision, waiting_signal, waiting_task, needs_attention, succeeded, failed, cancelled. Suspension is a mark beside the state.

| From | To | Condition |
| --- | --- | --- |
| running | waiting_(step kind) | that is the current step |
| running | succeeded | no steps left |
| waiting | running, next step | the step's own condition is true in the database |
| waiting_action | needs_attention | outcome unknown |
| any open | failed | runner, or a person as `terminated` |
| any open | cancelled | a person |

Step conditions: timer due; enough approvals and no rejection; action succeeded; latest decision approved; signal present or deadline with `continue`; task done or deadline with `continue`.
