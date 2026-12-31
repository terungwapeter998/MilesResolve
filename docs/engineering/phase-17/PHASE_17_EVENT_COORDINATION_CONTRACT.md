# Events

**Not integrated with the Phase 8 event system.** Workflows neither publish nor consume events. A signal is sent through the console API by a signed-in principal with `workflow.operate`, to one named run.

A signal sent before the run reaches the step still counts when it gets there.
