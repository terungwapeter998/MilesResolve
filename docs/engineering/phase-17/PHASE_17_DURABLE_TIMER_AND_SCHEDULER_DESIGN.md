# Timers

A timer is `resume_at` on the run, set from the database clock in UTC; it survives restarts and is applied late if the runner was down. A run may also have a deadline of at most 90 days.

Suspension pushes the step timer back by the time suspended. It does **not** move the run deadline, and a task's shown due time is not moved either.

No recurring or calendar schedules.
