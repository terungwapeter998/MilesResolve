# Business decisions

A `decision` step waits for a Phase 15 record with subject type `workflow_run`, the run's id and the named type. The latest one counts: approved or conditionally eligible advances, rejected fails, anything else waits until the deadline.

The run does not request the decision; a person does. Its facts may be attested by that person, as Phase 15 allows. Conditions attached to a conditional approval are not enforced by the run.
