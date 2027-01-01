# Phase 27 — Adversarial reliability scenario catalogue

304 scenarios in 38 categories, 8 each. **None has been executed.**

Each category states the preconditions, telemetry, containment, integrity requirement and evidence location that apply to all its
rows; each row gives the failure, the injection, the expected behaviour and recovery, and the method with its pass criterion.
Evidence goes to `docs/phase-27/evidence/<ID>/` and `operator recovery-record`.

Methods: **U** unit · **I** integration on a throwaway PostgreSQL · **C** chaos on a test compose deployment (`tools/reliability`)
· **L** load · **M** manual exercise · **D** design review (the component does not exist, so nothing can be injected).
"GAP" means the expected behaviour is not what the system does today.

## 01 API availability (AVL)
Pre: processes ready. Telemetry: `http.request` by surface and class, `/healthz`, `/readyz`. Containment: one surface. Integrity: nothing acknowledged is lost.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| AVL-01 | Intake process exits | kill ingest | Senders see refused connections; Docker restarts it | C · back within 60 s |
| AVL-02 | Console process exits | kill console | Sessions survive in the database; no re-sign-in | C · same cookie works |
| AVL-03 | Handler throws | force an exception in one route | 5xx for that request; process stays up | I · next request 200 |
| AVL-04 | In-flight limit reached | 600 slow console requests | 503 with retry-after, reason `overloaded` | L · no unbounded queue |
| AVL-05 | Connection limit reached | 1,500 idle sockets to intake | Excess dropped at `maxConnections`; others served | L · health stays 200 |
| AVL-06 | SIGTERM with requests open | stop during load | Open requests finish; forced exit at 15 s | C · no accepted message missing |
| AVL-07 | Admin port already taken | start two on one port | Start fails loudly | I · non-zero exit |
| AVL-08 | Required setting missing | start without `PGHOST` | `checkConfig` refuses to start | U · names the setting |

## 02 Request latency (LAT)
Pre: baseline load. Telemetry: latency buckets per surface, slow requests logged over 1 s. Containment: timeouts per request. Integrity: a timed-out write is committed or rolled back, never partial.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| LAT-01 | Slow sender | trickle a request body | Cut at 10 s request timeout | I · socket closed |
| LAT-02 | Slow headers | trickle headers | Cut at 5 s | I · socket closed |
| LAT-03 | Slow query | `pg_sleep` in a statement | Cancelled at 10 s statement timeout | I · 5xx, connection reusable |
| LAT-04 | Lock wait | hold a row lock elsewhere | Statement timeout, no hang | I · bounded at 10 s |
| LAT-05 | Large list request | 100k rows behind a list route | Paged or bounded result | I · response bounded |
| LAT-06 | Provider slow on sign-in | delay token endpoint | Token exchange times out; sign-in fails closed | I · no session made |
| LAT-07 | Key set slow | delay JWKS | 'unknown key' after timeout, cached keys still used | I · signed-in users unaffected |
| LAT-08 | Tail under spike | `load.ts spike` | p99 recorded per stage and returns after | L · p95 recovers within 2 min |

## 03 Database connectivity (DBC)
Pre: load on. Telemetry: `worker.failed`, 5xx, `mr_db_connections`. Containment: fail the request, keep the process. Integrity: no acknowledgement without a commit.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| DBC-01 | Database stops 60 s | CX-01 | 503 from intake; loops resume without restart | C · no lost or doubled rows |
| DBC-02 | Connect hangs | drop SYN to port 5432 | Give up at 3 s | I · error, not hang |
| DBC-03 | Pool exhausted | 200 concurrent slow queries | Waiters fail at the connect timeout | L · process stays live |
| DBC-04 | Server connection limit | open connections to `max_connections` | Alert above 80%; new work fails cleanly | I · alert expression true |
| DBC-05 | Connection cut mid-transaction | terminate backend | Rolled back; event redelivered after lease | I · single effect |
| DBC-06 | Commit reply lost | cut network at commit | Caller sees failure; idempotency key prevents a second record | I · one row |
| DBC-07 | Wrong password after rotation | change role password only | Readiness fails; no crash loop hides it | C · `/readyz` 503 |
| DBC-08 | Database restarts under the ledger | restart database | Sealing resumes, chain unbroken | C · verification passes |

## 04 Database integrity (DBI)
Pre: seeded tenants. Telemetry: refusals with codes, ledger findings. Containment: constraint or trigger refuses. Integrity: invariants hold after every case.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| DBI-01 | Direct update of evidence | UPDATE a sealed record as app role | Refused | I · permission error |
| DBI-02 | Chain altered by superuser | edit one entry | Verification reports a broken chain; alert | I · `mr_ledger_broken_chains` > 0 |
| DBI-03 | Closed incident edited | update after close | Refused | I · error 55000 |
| DBI-04 | Incident entry deleted | delete as platform role | Refused | I · error |
| DBI-05 | Serious incident closed unproven | close without root cause | Refused | I · error 55000 |
| DBI-06 | Migration file edited | change an applied file | `migrate.py` stops | I · non-zero exit |
| DBI-07 | Partial migration | fail mid-file | Whole file rolled back | I · no new objects |
| DBI-08 | Cross-tenant reference | insert child pointing at another tenant | Composite key or RLS refuses | I · error |

## 05 Database concurrency (DBX)
Pre: two sessions. Telemetry: `mr_db_deadlocks_total`, retries. Containment: locks per row or key. Integrity: one winner, no double effect.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| DBX-01 | Two workers claim one event | run two relays | One claim each; the other skips | I · processed once |
| DBX-02 | Deadlock | cross-order updates | One aborted, retried with backoff | I · both eventually done |
| DBX-03 | Same idempotency key twice at once | parallel posts | One stored | I · one row |
| DBX-04 | Two releases of one hold | parallel updates | Second changes nothing | I · one release |
| DBX-05 | Grant used twice at once | parallel sends | One send | I · single use |
| DBX-06 | Stale worker finishes late | resume after lease taken | Fenced by attempt number | I · no change, `superseded` |
| DBX-07 | Merge during message placement | merge while continuity runs | Serialised; no orphan | I · consistent links |
| DBX-08 | Spend limit race | parallel AI requests at the limit | Limit not exceeded | I · total within limit |

## 06 Cache availability (CAV)
There is no shared cache. In-process caches: signing keys, recovery hold, per-address limiter. Telemetry: process logs. Containment: per process. Integrity: a cache never grants what the database refuses.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| CAV-01 | Key cache empty at start, provider down | block JWKS, restart console | New sign-ins fail; nothing accepted unverified | I · 4xx/5xx only |
| CAV-02 | Key cache lost on restart | restart console | Refetched on first use | I · one fetch |
| CAV-03 | Hold cache cannot refresh | break the query | Treated as held | U · true |
| CAV-04 | Hold cache first read | new process, database down | Held | U · true |
| CAV-05 | Limiter state lost | restart intake | Limits reset; in-flight cap still applies | I · cap holds |
| CAV-06 | Limiter memory under many addresses | 1M distinct addresses | Memory bounded | L · RSS plateaus |
| CAV-07 | Shared limiter across replicas | run two intakes | GAP: each counts alone, limit doubles | D · recorded |
| CAV-08 | Cache stampede on key rotation | 500 sign-ins with new kid | One refresh, not 500 | I · bounded fetches |

## 07 Cache consistency (CCS)
Pre: running caches. Telemetry: auth refusals. Containment: short lifetimes. Integrity: revocation is decided in the database.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| CCS-01 | Suspended member, live token | suspend | Refused at next database read | I · 401/403 |
| CCS-02 | Suspended tenant | suspend | Tenant token refused by database | I · no rows |
| CCS-03 | Revoked signing key still cached | remove from provider | Dropped at refresh | I · eventually refused |
| CCS-04 | Hold placed, cached "not held" | place hold | Honoured within 5 s | I · no send after 5 s |
| CCS-05 | Hold released, cached "held" | release | Work resumes within 5 s | I · resumes |
| CCS-06 | Policy suspended mid-run | suspend | Next decision reads unavailable | I · no stale permit |
| CCS-07 | Role removed | revoke permission | Next request refused | I · 403 |
| CCS-08 | Browser shows old state | act on a stale screen | Server checks current version and refuses | I · conflict |

## 08 Event publication (EVP)
Pre: tenant with producers. Telemetry: backlog. Containment: same transaction as the change. Integrity: change and event commit together.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| EVP-01 | Publish fails | violate the contract | Change rolled back | I · neither exists |
| EVP-02 | Crash after change before commit | kill backend | Neither exists | I · none |
| EVP-03 | Unknown event type | publish unregistered | Refused | U · error |
| EVP-04 | Contract changed incompatibly | edit a locked schema | Lock check fails | U · CI fails |
| EVP-05 | Oversized data | very large field | Refused by contract or constraint | I · error |
| EVP-06 | Publish for another tenant | forge tenant id | RLS refuses | I · error |
| EVP-07 | Duplicate publish | retry the request | Idempotency prevents a second | I · one event |
| EVP-08 | HTTP trace to event | publish from a request | GAP: correlation id is not the request's trace | D · recorded |

## 09 Event consumption (EVC)
Pre: waiting deliveries. Telemetry: `event.retry`, `event.parked`. Containment: one delivery. Integrity: database effect once.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| EVC-01 | Worker killed mid-handler | CX-02 | Redelivered after lease | C · one effect |
| EVC-02 | Poison event | handler always throws | Parked after 8 attempts | I · parked, alert |
| EVC-03 | Process-killing event | handler exits | Attempt counted at claim; parked eventually | I · bounded |
| EVC-04 | Unsupported version | publish v99 | Parked at once | I · `unsupported_version` |
| EVC-05 | Permanent SQL error | constraint violation | Parked without retries | I · parked |
| EVC-06 | Transient error | serialisation failure | Retried with jittered backoff | I · succeeds |
| EVC-07 | Out of order | deliver newer first | Handler tolerates it | I · final state right |
| EVC-08 | Operator replays a parked event | resolve it | Applied once | I · one effect |

## 10 Queue saturation (QUE)
Pre: producers faster than consumers. Telemetry: `mr_backlog`, oldest age. Containment: per-tenant batch share and intake cap. Integrity: nothing consequential silently dropped.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| QUE-01 | Event backlog grows | pause worker, send load | Alert after 5 min oldest; drains | C · drains to zero |
| QUE-02 | Intake cap reached | 100k pending for one tenant | Refused with a status, not dropped | I · sender told |
| QUE-03 | One tenant floods | 10k events, then one from another | Other served within a batch | I · bounded wait |
| QUE-04 | AI queue stuck | stall provider | Queued age alerts | I · alert true |
| QUE-05 | Continuity backlog | stop worker | `mr_continuity_waiting_oldest_seconds` alerts | I · alert true |
| QUE-06 | Callback flood | many callbacks | Alert above 100 waiting | L · applied later |
| QUE-07 | Connector webhooks waiting | unset connector secrets | Alert after 10 min | I · alert true |
| QUE-08 | Backlog after long outage | 1 h stop then start | Drains without starving new work | L · new work under 60 s |

## 11 Worker failure (WRK)
Pre: loops running. Telemetry: `mr_loop_age_seconds`. Containment: one loop's failure is caught. Integrity: leases and states make redo safe.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| WRK-01 | Whole worker stuck | CX-03 | Health fails, alert; resumes on unpause | C · no duplicates |
| WRK-02 | One loop awaits forever | stub a hanging call | Only that loop's age rises; `/healthz` 503 | U/C · named loop |
| WRK-03 | One job throws | break a housekeeping job | Others still run | I · metrics reported |
| WRK-04 | One tenant's data breaks a pass | corrupt one tenant's row | Others proceed | I · logged, isolated |
| WRK-05 | SIGTERM mid-pass | stop | Loops finish and pools close | C · clean exit |
| WRK-06 | Memory limit kill | constrain memory | Restarted; leases expire | C · work completes |
| WRK-07 | Two workers by mistake | start twice | Claims stay exclusive | C · no duplicate sends |
| WRK-08 | Unhealthy but not restarted | leave stuck | GAP: Docker does not restart unhealthy containers | D · alert is the control |

## 12 Workflow durability (WFL)
Pre: runs in progress. Telemetry: `mr_workflow_runs_*`. Containment: per run. Integrity: a step's effect once; state is in the database.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| WFL-01 | Crash between steps | kill worker | Run resumes from its state | I · no repeated step |
| WFL-02 | Step fails repeatedly | force error | Quarantined after 8, alert | I · set aside |
| WFL-03 | Action outcome unknown | drop the receiver's reply | `needs_attention`, not retried | I · no second send |
| WFL-04 | Definition changed mid-run | publish new version | Run keeps its version | I · old steps |
| WFL-05 | Approval expires while down | long stop | Expired, not executed | I · no send |
| WFL-06 | Undo step fails | fail compensation | Visible for a person | I · needs attention |
| WFL-07 | Duplicate start | same start key twice | One run | I · one |
| WFL-08 | Terminate while executing | terminate | No further steps; sent action still tracked | I · operation retained |

## 13 Timer and scheduling failure (TMR)
Pre: timed work. Telemetry: overdue gauges. Containment: state-based timers. Integrity: late is acceptable, twice is not.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| TMR-01 | Worker down past a wait | stop 1 h | Fires once on return | I · once |
| TMR-02 | Task deadline missed | stop worker | Overdue alert | I · alert true |
| TMR-03 | SLA sweep stale | stall support loop | `SupportSweepStale` | I · alert true |
| TMR-04 | Scheduled report missed | stop across schedule | Runs once, not once per missed slot | I · one run |
| TMR-05 | Retention late | hold then release | Purges on next pass under current holds | I · held data kept |
| TMR-06 | Lease shorter than work | 130 s handler | Fenced; no double effect | I · superseded |
| TMR-07 | Timestamp in the future | signed message dated ahead | Refused beyond tolerance | I · rejected |
| TMR-08 | Monthly boundary | spend at month end | Counted in the right month | U · correct |

## 14 AI provider failure (AIP)
Pre: a configured model (test double). Telemetry: `ai.request` code, `ai.breaker_opened`. Containment: breaker per model. Integrity: no invented result; billed-unknown recorded.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| AIP-01 | Provider down | 503 always | Retries with backoff, breaker opens | I · calls stop |
| AIP-02 | Fallback also down | both fail | Task fails visibly | I · failed with code |
| AIP-03 | Timeout after submit | accept then hang | `submission_unknown`, not resent | I · one call |
| AIP-04 | Rate limited | 429 | Backed off | I · delayed retry |
| AIP-05 | Key refused | 401 | Alert `ModelKeyRefused` | I · no retry storm |
| AIP-06 | Key file removed | delete file | Provider off; work waits or fails with code | I · no crash |
| AIP-07 | Redirect from provider | 302 | Refused | I · error |
| AIP-08 | Recovery | restore after breaker | Half-open probe then closes | U · closes |

## 15 AI response degradation (AIR)
Pre: test double. Telemetry: `ai.task_failed` codes. Containment: validation before use. Integrity: invalid output changes nothing.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| AIR-01 | Not JSON | plain text | `invalid_*` failure | I · nothing stored |
| AIR-02 | Wrong schema | missing field | Refused | I · nothing stored |
| AIR-03 | Fabricated evidence | quote absent from source | Refused | I · `invalid_evidence` |
| AIR-04 | Truncated stream | cut mid-answer | Treated as failure | I · no partial result |
| AIR-05 | Oversized answer | huge output | Bounded | I · refused |
| AIR-06 | Injection in content | instructions in message | No tool or permission gained | I · no action |
| AIR-07 | Slow drift in quality | shift answers | `AiQualityChanged` when a workspace set thresholds | I · alert true |
| AIR-08 | Wrong language | other language | Refused | I · code recorded |

## 16 AI cost exhaustion (AIC)
Pre: limits set. Telemetry: spend ratio, budget codes. Containment: limit checked before the call. Integrity: spend recorded.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| AIC-01 | Operator limit reached | spend to limit | Refused `spend_limit` | I · no call |
| AIC-02 | Near limit | 80% | Alert | I · true |
| AIC-03 | Workspace budget gone | exhaust | `budget_exceeded` | I · no call |
| AIC-04 | Quota exceeded | many requests | Refused for that workspace only | I · others work |
| AIC-05 | Retry multiplies cost | failing model | Attempts bounded | U · bounded |
| AIC-06 | Agent loop | tool loop | Stopped at step and deadline limits | I · ends |
| AIC-07 | Answer billed, reply lost | drop reply | Recorded unknown | I · not resent |
| AIC-08 | Evaluation run drains budget | large dataset | Bounded by run limits | I · stops |

## 17 Connector failure (CON)
Pre: installation with test provider. Telemetry: installation state, sync errors. Containment: per installation. Integrity: external state not assumed.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| CON-01 | Provider API down | 503 | Backoff, then later | I · resumes |
| CON-02 | Credential revoked | 401 | `reauthentication_required` | I · stops calling |
| CON-03 | Sync interrupted | kill mid-page | Resumes from cursor | I · no gaps |
| CON-04 | Duplicate webhook | resend | Applied once | I · one effect |
| CON-05 | Bad signature | tamper | Refused | I · 4xx |
| CON-06 | Missing callback | never call | Status check or `accepted` alert | I · not claimed done |
| CON-07 | External change mid-sync | edit during read | Later sync converges; conflict visible | I · consistent |
| CON-08 | Redirect or private address | malicious URL | Refused by transport | U · error |

## 18 External provider rate limiting (RTL)
Pre: test receiver. Telemetry: retry codes, paused destinations. Containment: per destination. Integrity: refusals are not outcomes.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| RTL-01 | 429 on send | return 429 | Retried later | I · delayed |
| RTL-02 | Retry-After given | header | GAP unless the connector honours it: verify | I · wait respected |
| RTL-03 | Persistent 429 | always | Destination paused | I · paused, alert |
| RTL-04 | One tenant's destination throttled | per tenant | Others unaffected | I · isolated |
| RTL-05 | AI 429 | provider | Breaker not opened by one | U · closed |
| RTL-06 | Identity provider throttles | 429 on token | Sign-in fails clearly | I · no session |
| RTL-07 | Our limiter on a sender | 2,000/min | 429 to that address only | L · others 2xx |
| RTL-08 | Senders behind one proxy | many behind one IP | GAP: limited as one unless proxy trust set | L · recorded |

## 19 Network partition (NET)
Pre: compose network. Telemetry: failure codes. Containment: timeouts. Integrity: unknown stays unknown.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| NET-01 | Worker cut off | CX-06 | Fails, retries, recovers | C · no false "sent" |
| NET-02 | Intake cut from database | disconnect | 503 | C · nothing accepted |
| NET-03 | Console cut from provider | disconnect | Existing sessions work | C · pages load |
| NET-04 | One-way loss | drop replies only | Timeouts fire | C · bounded |
| NET-05 | Cut after request sent | drop response | Operation `unknown` | I · not resent |
| NET-06 | Half-open database socket | silent drop | Query timeout 12 s | I · connection discarded |
| NET-07 | Ledger isolated | disconnect | Capture continues | C · seals later |
| NET-08 | Flapping link | repeat cut | No retry storm | C · rate bounded |

## 20 DNS failure (DNS)
Pre: names used for provider, database, receivers. Telemetry: failure codes. Containment: timeouts. Integrity: resolution failure means not sent.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| DNS-01 | Database name fails | break resolver | Connect error, retried | C · recovers |
| DNS-02 | Receiver name fails | unknown host | Definite failure, retriable | I · not `unknown` |
| DNS-03 | Provider name fails | block | Breaker behaviour | I · opens |
| DNS-04 | JWKS name fails | block | Cached keys | I · sessions work |
| DNS-05 | Name resolves to private address | rebinding | Transport refuses | U · refused |
| DNS-06 | Slow resolution | delay | Within the call timeout | I · bounded |
| DNS-07 | Public names expire | operator | Nothing monitors it: GAP | M · recorded |
| DNS-08 | Alias missing in compose | remove alias | Sign-in fails loudly | C · clear error |

## 21 Certificate expiration (CRT)
Pre: TLS profile. Telemetry: TLS error codes. Containment: one endpoint. Integrity: never fall back to plain.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| CRT-01 | Edge certificate expired | expired cert | Clients refuse | M · visible |
| CRT-02 | Provider certificate expired | receiver | Send fails, not skipped | I · failure |
| CRT-03 | Identity provider's expired | expired | Sign-in fails closed | I · no session |
| CRT-04 | Private CA missing | unset `MR_EXTRA_CA_CERTS` | Sign-in fails | C · clear error |
| CRT-05 | Expiry warning | 14 days left | GAP: no expiry monitor | D · recorded |
| CRT-06 | Intake own TLS files missing | remove | Start fails or serves plain behind proxy as configured | I · documented |
| CRT-07 | Database TLS required, no cert | `PGSSLMODE=require` | Connection refused | I · fails closed |
| CRT-08 | Renewal without restart | replace files | GAP: intake reads at start only | I · restart needed |

## 22 Secret-store failure (SEC)
Secrets are files. Telemetry: security check gauge. Containment: affected capability only. Integrity: never proceed unsigned.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| SEC-01 | Token key missing | remove | Process does not start | I · exits |
| SEC-02 | Destination secrets unmounted | remove directory | Nothing sent | I · waits |
| SEC-03 | One destination secret gone | delete file | That send fails definitely | I · others go |
| SEC-04 | Ledger key unreadable | chmod | Signing-unavailable alert | I · true |
| SEC-05 | Connector secret gone | delete | Installation errors, no call | I · none |
| SEC-06 | Password given as value | set env | Security check fails | U · failed |
| SEC-07 | Token key rotated partially | one process old | Old tokens refused by database | C · visible |
| SEC-08 | Secrets lost in a rebuild | restore without `secrets/` | Cannot sign or connect; documented | M · keep a copy |

## 23 Storage failure (STG)
Pre: volumes. Telemetry: `mr_db_size_bytes`, errors. Containment: stop accepting. Integrity: committed data survives.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| STG-01 | Database disk full | small volume | Writes fail, intake 503 | C · no partial |
| STG-02 | Disk usage warning | 85% | GAP: free space not visible to the platform | D · host monitor |
| STG-03 | Data volume read-only | remount | Writes refused | C · clear errors |
| STG-04 | Anchor volume full | fill | Checkpoint failure alert | I · true |
| STG-05 | Backup disk full | fill target | Script fails, leaves `.partial` | M · not counted |
| STG-06 | Log disk full | fill | Processes continue | C · serve |
| STG-07 | Attachment storage large | many files | Bounded by size limits | I · refused |
| STG-08 | Volume lost | delete test volume | Restore from backup | M · restored |

## 24 Backup corruption (BKP)
Pre: a backup set. Telemetry: exercise records. Containment: checks before destruction. Integrity: a bad backup is never restored over good data.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| BKP-01 | Flipped byte | edit dump | Checksum fails, stop | M · database untouched |
| BKP-02 | Missing file | delete | Checksum fails | M · stop |
| BKP-03 | Wrong key | other identity | Fails before drop | M · database untouched |
| BKP-04 | Key lost | none | Backup unusable; keep two copies | D · recorded |
| BKP-05 | Dump and checksums both altered | attacker | GAP: checksums are unsigned; age detects altered ciphertext, not replacement | M · recorded |
| BKP-06 | Interrupted backup | kill | `.partial` not promoted | M · absent |
| BKP-07 | No recipient set | run | Refuses | M · exit 2 |
| BKP-08 | Backup silently stops | disable schedule | `NoRecentBackup` after 26 h | I · true |

## 25 Disaster recovery (DRC)
Pre: test host. Telemetry: exercises, hold gauge. Containment: recovery hold. Integrity: see the recovery integrity report.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| DRC-01 | Database lost | new host, restore | Service returns | M · timed |
| DRC-02 | Whole host lost | rebuild | Needs backup and secrets held elsewhere | M · timed |
| DRC-03 | Restore older schema | old backup | Migrations applied | M · current schema |
| DRC-04 | Restore fails midway | corrupt table | Stops; no services start | M · stopped |
| DRC-05 | Hold placed by restore | run restore | Worker sends nothing | M · zero sends |
| DRC-06 | Release without note | empty note | Refused | I · error |
| DRC-07 | Ledger behind anchors | old backup | Reported truncated | M · reported |
| DRC-08 | Identity provider database lost | restore its dump | Sign-in works | M · works |

## 26 Deployment regression (DEP)
Pre: previous version running. Telemetry: `version` in logs, smoke. Containment: health gate. Integrity: migrations expand only.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| DEP-01 | Process crashes at start | bad build | Unhealthy; roll back image | M · smoke fails |
| DEP-02 | Error rate rises | faulty route | Burn alert | L · fires |
| DEP-03 | Old code, new schema | roll back code | Still works | I · tests pass |
| DEP-04 | New code, old schema | skip setup | Worker readiness fails | C · 503 |
| DEP-05 | Migration blocks | long lock | Timeout or lock acknowledged | I · measured |
| DEP-06 | Missing new setting | omit | Refused at start where required | U · named |
| DEP-07 | Performance regression | slow query | Load comparison shows it | L · compared |
| DEP-08 | Automatic rollback | bad release | GAP: manual only | D · recorded |

## 27 Tenant fairness (TNF)
Pre: several tenants. Telemetry: aggregates only. Containment: per-tenant caps. Integrity: one tenant cannot spend another's allowance.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| TNF-01 | Many small tenants | 500 tenants | All served each cycle | L · max wait bounded |
| TNF-02 | One large tenant | 90% of load | Others' latency holds | L · p95 within 2x |
| TNF-03 | Abusive sender | flood one connection | Limited and capped | L · others 2xx |
| TNF-04 | AI-heavy tenant | many tasks | Budget and quota bound it | I · others run |
| TNF-05 | Connector-heavy tenant | big sync | Bounded per pass | I · others sync |
| TNF-06 | Onboard at peak | add tenant under load | Works | L · succeeds |
| TNF-07 | Suspend with work running | suspend | Work stops, others unaffected | I · none after |
| TNF-08 | Heavy report | large export | Statement timeout bounds it | I · bounded |

## 28 Cross-tenant telemetry isolation (TTI)
Pre: two tenants. Telemetry: the thing under test. Containment: admin port on loopback or internal. Integrity: no tenant data in labels.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| TTI-01 | Tenant id as label | log with tenant field | Not exported as a label | U · absent |
| TTI-02 | Personal data in a field | log an email key | Redacted | U · masked |
| TTI-03 | Secret in a field | log a password key | Redacted | U · masked |
| TTI-04 | Error message with data | throw with PII | Only a code logged | I · no text |
| TTI-05 | Metrics from public port | GET /metrics on intake | Not served | C · not 200 |
| TTI-06 | Query string with token | call with secret in URL | Path not logged | I · absent |
| TTI-07 | Caller forges trace id | send traceparent | Ignored | I · new id |
| TTI-08 | Workspace reads platform incidents | tenant query | Refused | I · error |

## 29 Resource exhaustion (RSX)
Pre: limited containers. Telemetry: health, database figures. Containment: limits. Integrity: refusal over corruption.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| RSX-01 | CPU starved | cpu quota | Slower, still correct | L · no errors of state |
| RSX-02 | Memory pressure | low limit | Restart, recover | C · consistent |
| RSX-03 | File descriptors | low ulimit | Refused connections | L · recovers |
| RSX-04 | Large body | 100 MB post | Rejected early | I · 413/400 |
| RSX-05 | Deep JSON | nesting | Rejected, no crash | I · alive |
| RSX-06 | Event loop blocked | huge export | Health slow; bounded output | L · measured |
| RSX-07 | Pools across processes | all at max | Total under server limit | I · computed |
| RSX-08 | Container limits | none set | GAP: compose sets no CPU or memory limits | D · recorded |

## 30 Observability infrastructure failure (OBS)
No collector is run. Telemetry: stdout and pull metrics. Containment: never block work. Integrity: business records do not depend on logs.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| OBS-01 | Nobody scrapes | none | Work unaffected | C · normal |
| OBS-02 | Scrape stalls | slow reader | Work unaffected | I · normal |
| OBS-03 | Stdout consumer stalls | pause log driver | Behaviour to be measured | C · recorded |
| OBS-04 | Metric series grow | many code values | Labels allow-listed; codes bounded | L · series stable |
| OBS-05 | Metrics reset on restart | restart | Rates handle it | M · correct |
| OBS-06 | Prometheus down | stop | Alerts silent: GAP, no watchdog | D · recorded |
| OBS-07 | Gauge query fails | break one | `worker.failed`, other jobs run | I · logged |
| OBS-08 | Stale gauge | stop worker | `ProcessDown` covers it | I · fires |

## 31 Clock skew (CLK)
Pre: shiftable clock. Telemetry: refusals. Containment: database time for records. Integrity: expiry judged by one clock.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| CLK-01 | Worker ahead 10 min | faketime | Leases use database time | I · unchanged |
| CLK-02 | Token minter ahead | skew | Tokens refused beyond tolerance | I · refused |
| CLK-03 | Sender clock wrong | old timestamp | Refused | I · rejected |
| CLK-04 | Database clock jumps back | set back | No duplicate firing | I · once |
| CLK-05 | Database clock jumps forward | set ahead | Expiries occur; no send without grant | I · safe |
| CLK-06 | Heartbeat under jump | shift | Brief false stall possible | U · recorded |
| CLK-07 | DST change | local zone | UTC everywhere | U · unaffected |
| CLK-08 | Drift unmonitored | none | GAP: no NTP check | D · host monitor |

## 32 Retry storms (RTS)
Pre: failing dependency under load. Telemetry: retry counts. Containment: caps, jitter, breakers. Integrity: retries are idempotent.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| RTS-01 | Synchronised retries | fail 1,000 events at once | Full jitter spreads them | U · spread |
| RTS-02 | Unbounded attempts | permanent fault | Stops at 8 | I · parked |
| RTS-03 | Layered retries | client and worker | Product stays bounded | D · computed |
| RTS-04 | Sender resends on 503 | resend | Deduplicated | I · one |
| RTS-05 | Recovery surge | restore dependency | Drains at batch rate | L · no collapse |
| RTS-06 | Loop spins on error | database down | Sleeps between passes | C · CPU low |
| RTS-07 | Breaker flapping | intermittent | Half-open admits little | U · bounded |
| RTS-08 | Retrying an unknown send | lost reply | Never | I · one send |

## 33 Concurrent deployment (CCD)
Pre: two operators or versions. Telemetry: migration output. Containment: locks. Integrity: one schema history.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| CCD-01 | Two migration runs | parallel | Second stops | I · one applies |
| CCD-02 | Old and new workers | both run | Unsupported versions parked, not lost | I · replayable |
| CCD-03 | Provision during traffic | rerun | No outage | C · serves |
| CCD-04 | Deploy during restore | start services early | Hold still stops sends | M · none sent |
| CCD-05 | Deploy during backup | both | Dump is a consistent snapshot | M · restores |
| CCD-06 | Two publishers of one config | parallel | One wins | I · conflict |
| CCD-07 | Key rotation during deploy | both | Documented order | M · no lockout |
| CCD-08 | Rollback over new data | old code | Unknown states handled | I · no crash |

## 34 Regional failure (REG)
One host, one region. Telemetry: external. Containment: none. Integrity: recovery from off-host copies only.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| REG-01 | Region lost | scenario | GAP: full outage until rebuilt | D · recorded |
| REG-02 | Backups in same region | audit | Must be copied elsewhere | M · verified |
| REG-03 | Secrets in same region | audit | Same | M · verified |
| REG-04 | Provider region outage | simulate | As provider failure | I · AIP |
| REG-05 | Identity provider elsewhere down | block | No new sign-ins | C · sessions work |
| REG-06 | Data residency on rebuild | choose region | Follows Phase 26 transfer records | M · checked |
| REG-07 | DNS repoint | move host | Manual | M · timed |
| REG-08 | Standby database | none | GAP: no replica | D · recorded |

## 35 Security incident (SIN)
Pre: test data. Telemetry: security log, alerts. Containment: revoke, suspend. Integrity: preserve evidence.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| SIN-01 | Refresh token replayed | reuse | Session ended, alert | I · both |
| SIN-02 | Probing | many refusals | Denial alert | L · fires |
| SIN-03 | Forged webhooks | flood | Refused and alerted | L · fires |
| SIN-04 | Break-glass opened | grant | Alert | I · fires |
| SIN-05 | Destination secret leaked | rotate | Old stops working | M · done |
| SIN-06 | Token key leaked | rotate | Old tokens refused | M · done |
| SIN-07 | Evidence tampering | edit | Detected | I · DBI-02 |
| SIN-08 | Incident to privacy record | personal data involved | Recorded in governance incidents too | M · linked |

## 36 Data deletion and restoration conflict (DDR)
Pre: erasure or hold after a backup. Telemetry: journal. Containment: recovery hold. Integrity: erased stays erased.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| DDR-01 | Erased customer returns | restore | Replay journal, erase again | M · gone before release |
| DDR-02 | Legal hold missing | restore | No purge under recovery hold; re-place | M · data kept |
| DDR-03 | Consent withdrawal lost | restore | No replies sent while held; re-record | M · none sent |
| DDR-04 | Restriction lost | restore | Re-applied before release | M · enforced |
| DDR-05 | Revoked access returns | restore | Checked before console exposed | M · revoked again |
| DDR-06 | Journal itself old | journal not exported | GAP: export schedule is manual | M · recorded |
| DDR-07 | Retention purge after release | release | Purges under re-placed holds | M · correct |
| DDR-08 | Outside erasure request forgotten | restore | Listed by journal or receiver | M · reconciled |

## 37 External outcome uncertainty (UNK)
Pre: test receiver. Telemetry: `mr_operations_open{state="unknown"}`. Containment: never blind replay. Integrity: at most one effect.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| UNK-01 | Reply lost | drop | `unknown`, reconciled by a person or check | I · one send |
| UNK-02 | Worker dies after send | kill | Not resent | C · one send |
| UNK-03 | Timeout | slow receiver | `unknown` | I · one send |
| UNK-04 | 5xx after effect | effect then 500 | Not assumed failed | I · checked |
| UNK-05 | Late callback | after unknown | Settles it | I · settled |
| UNK-06 | Contradicting callback | disputes success | Critical alert | I · fires |
| UNK-07 | Restore shows unsent | old backup | Held until receivers asked | M · no resend |
| UNK-08 | AI unknown | lost reply | Recorded, not rerun | I · once |

## 38 Recovery under live traffic (RLT)
Pre: load on. Telemetry: backlog, error ratio. Containment: batch limits. Integrity: no loss, no doubles.

| ID | Failure | Injection | Expected behaviour and recovery | Method · pass |
|---|---|---|---|---|
| RLT-01 | Database returns under load | CX-01 plus load | Recovers, no storm | C/L · p95 back |
| RLT-02 | Worker returns with backlog | stop 10 min | Drains while new work moves | L · measured |
| RLT-03 | Intake restart | CX-05 plus load | Accepted means stored | C · count matches |
| RLT-04 | Ledger returns | CX-04 plus load | Catches up | C · lag to zero |
| RLT-05 | Release hold with backlog | release | Expired approvals not sent | I · refused |
| RLT-06 | Provider returns | close breaker | Gradual | I · probe first |
| RLT-07 | Senders retry en masse | resend | Deduplicated and limited | L · stable |
| RLT-08 | Second failure during recovery | repeat fault | Same guarantees | C · holds |
