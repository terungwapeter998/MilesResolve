# Execution contract

A step requests an operation with exactly the arguments given at start. The run advances only on `succeeded`; acceptance is not completion. `unknown` is never treated as either success or failure.

A run that failed on a deadline may leave an approved, unsent action: it is held and a person cancels it.
