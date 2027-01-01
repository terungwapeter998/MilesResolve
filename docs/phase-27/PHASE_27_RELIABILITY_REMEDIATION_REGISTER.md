# Remediation

Owners are unassigned: the repository names none.

| Order | Action | Gaps | Done when |
|---|---|---|---|
| 1 | Run tests, typecheck, migrations | all | pass on a clean database |
| 2 | Drill a restore | G01, G02 | recorded with timings |
| 3 | Install the timers, set a destination, keep secrets separately | G10, G17 | a week of records |
| 4 | Give alert addresses, name a responder | G07 | a test alert reaches a person |
| 5 | Run `certs.sh`, start, run the security check | G08 | passes |
| 6 | Run load profiles, then set limits | G14 | measured |
| 7 | Run CX-01..06 | — | observations recorded |
| 8 | Export spans; `traceparent` outbound | G12 | one id across a journey |
| 9 | Decide standby, region, outside probe | G09, G15 | approved |
| 10 | Shared rate limit before a second intake | G13 | limit holds across two |
