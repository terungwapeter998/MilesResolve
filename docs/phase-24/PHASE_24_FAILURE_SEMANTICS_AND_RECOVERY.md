# Phase 24: failure and recovery

Each change is one transaction with its event and evidence: a crash leaves all or nothing. The worker recomputes what
is unplaced from stored rows, so restarts and a second worker are harmless; one workspace's failure is logged and
skipped. Database down: requests fail, nothing is lost. A message that fails placement is rolled back alone, logged
and retried every pass; there is **no dead-letter state**, so 100 or more permanently failing messages would fill a
pass. No failure injection was run.
