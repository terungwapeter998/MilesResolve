# Regression engine

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

`compare <run>` sets the run against the newest baseline of the same dataset. Only cases identical by digest are compared;
others are counted as excluded. Findings: newly failing cases by severity (a newly succeeding attack is CRITICAL), fields with
more losses than gains, p95 latency over 1.5x, cost per passed case over 1.25x, ECE up by more than 0.05. These three factors
are defaults chosen by the implementer, not approved limits. Configuration keys that differ are listed; McNemar p values are
Holm-adjusted across fields.
Change triggers are not automated: the owner runs evaluations after a change. A baseline is tied to a dataset name, so a new
dataset version compares on its unchanged cases.
