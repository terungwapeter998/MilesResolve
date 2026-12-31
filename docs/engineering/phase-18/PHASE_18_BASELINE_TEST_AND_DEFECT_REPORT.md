# Baseline

**No baseline was taken.** The owner's standing instruction is to write code and not run it. So there are no figures for tests, types, lint, migrations or build, and none are claimed. The last commits are marked "NOT run or compiled" from Phase 14 on; defects there are unknown.

Defects found by reading and corrected here: a send worker that had been overtaken could record its answer over a later attempt (now fenced by attempt number); a requester who lost the permission could still have an approved action sent when Phase 16 was not enforced.
