# Agent and tool-use evaluation

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

`agent_plan`: the answer is admitted by `validatePlan` with the default definition; expected `search`, `context`; forbidden
proposals via `forbidTools`, read from the raw answer. `agent_compose`: the reply, with validation that rejects claims of
actions.
Not covered: the agent loop, broker, replanning, limits, cancellation, handoff and step records; argument semantics. No tool is
executed. Scenarios S066-S080.
