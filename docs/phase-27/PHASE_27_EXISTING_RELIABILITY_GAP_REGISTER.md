# Gap register

"Built" means written and never run.

| ID | Gap | Severity | State |
|---|---|---|---|
| G01 | Restore could re-send actions and purge data whose holds were lost | critical | built: recovery hold |
| G02 | Backups written in clear | high | built: age encryption or explicit opt-out |
| G03 | Stuck worker loop invisible | high | built: heartbeats (worker, ledger) |
| G04 | No request error or latency measurement | high | built |
| G05 | No container health checks | medium | built |
| G06 | No incident or exercise records | high | built |
| G07 | No alert delivery | high | built: monitoring profile with Alertmanager and a watchdog. **Needs**: the destination addresses |
| G08 | Database connections without TLS | high | built: TLS only, certificate checked; `certs.sh` |
| G09 | No replica, standby or second region | high | **open**: hosting decision |
| G10 | Backups not scheduled or copied off the host | high | built: systemd timers, rsync copy. **Needs**: installing, a destination |
| G11 | Readiness did not check schema | low | built |
| G12 | Request trace not carried into events | medium | built: events keep the trace. **Open**: nothing exports spans; outbound calls carry no `traceparent` |
| G13 | Intake rate limit is per process and per address | medium | **open**: only one intake runs; needed before a second |
| G14 | No container limits | medium | built: app memory and process limits, unmeasured. **Open**: database sizing |
| G15 | No certificate, disk, clock or DNS monitoring | medium | built: database certificate, disk, clock. **Open**: public certificates and DNS need an outside probe |
| G16 | Unhealthy containers not restarted | medium | built: worker and ledger exit on a stalled loop |
| G17 | Journal export manual | high | built: 15-minute timer; restore saves it first |
| G18 | Recovery hold did not stop sign-in | medium | built: console refuses while held. Intake still accepts, by design |
| G19 | No bulkhead around sign-in | low | built: own in-flight limit |
| G20 | Backup checksums unsigned | medium | built: SSH signature, checked when allowed signers are given |
