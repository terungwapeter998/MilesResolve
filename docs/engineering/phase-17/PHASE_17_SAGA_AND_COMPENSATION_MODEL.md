# Compensation

An action step may name the operation that undoes it. After a run fails or is cancelled, and every one of its actions has a known outcome, a person can start an undo run: the compensations of the steps that succeeded, newest first, with arguments that person gives.

This is a new business operation, not a rollback. Steps without a compensation are not undone. A failed undo shows as a failed run and can be started again, which would repeat the parts that had succeeded: check before starting.
