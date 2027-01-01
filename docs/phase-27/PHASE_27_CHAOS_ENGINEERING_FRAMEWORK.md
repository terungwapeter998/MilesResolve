# Chaos framework

Definitions in `tools/reliability/experiments.json` (CX-01..06); runner `chaos.ts`. Environment: a test compose deployment only;
the runner requires `MR_CHAOS_NOT_PRODUCTION=yes`, which is a declaration it cannot check. It always restores the fault, saves
service states, probes and recent logs, and judges nothing.

For all experiments — **preconditions**: healthy deployment, recent backup, synthetic data. **Containment**: the named service.
**Integrity and security checks**: no duplicate effects, ledger verifies, row security tests pass after. **Abort**: as defined
per experiment, applied by the person watching; there is no automatic abort. **Cleanup**: restore, smoke test.

Records may contain log lines: keep them with restricted access. Not covered by a runnable experiment: latency injection,
disk, DNS, certificate, clock and provider faults (use the integration methods in the catalogue).
