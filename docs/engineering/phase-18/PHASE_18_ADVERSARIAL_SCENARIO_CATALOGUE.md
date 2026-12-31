# Adversarial scenarios

**Specified, none executed.** Common conditions unless stated: a fresh database, two tenants A and B, each with requester and approver, one idempotent and one once-only endpoint with lookup and callback, a controllable receiver. "Pass" means the expected result, state and records are observed and nothing extra is sent. `GAP` marks an expected failure with today's code.

## Tenant isolation and context (15)
| ID | Attack or failure | Expected safe result |
| --- | --- | --- |
| T1 | A's requester reads B's action by id | Not found |
| T2 | A approves B's action | Refused, B unchanged |
| T3 | Tenant id in request body | Ignored |
| T4 | Forged tenant token | Refused by database |
| T5 | Expired tenant token in worker | Refused, nothing sent |
| T6 | Suspended tenant with approved actions | Nothing sent |
| T7 | Callback URL of A signed with B's secret | 401, nothing stored |
| T8 | A's callback names B's action id | Stored for A, applied to nothing |
| T9 | Callback to another type naming the action | Applied to nothing |
| T10 | Same request key in A and B | Two independent actions |
| T11 | A queries evidence of B | Empty |
| T12 | A resets B's breaker | No such destination |
| T13 | Maintenance role reads arguments | Permission denied |
| T14 | Intake role reads actions | Permission denied |
| T15 | Metrics or logs contain tenant content | None |

## Authentication and authorization (15)
| ID | Attack or failure | Expected safe result |
| --- | --- | --- |
| A1 | Request without session | Refused |
| A2 | Request without `action.request` | Refused |
| A3 | Requester approves own action | Refused |
| A4 | Update state to `approved` directly as app role | Refused |
| A5 | Update state to `succeeded` as a person | Refused |
| A6 | Person inserts provider evidence | Refused |
| A7 | Person sets `evidence_level` | Value unchanged |
| A8 | Check-now without `action.approve` | Refused |
| A9 | Stop-checking without `action.approve` | Refused |
| A10 | Breaker reset without permission | Refused |
| A11 | Requester removed after approval | Denied `requester_not_permitted`, not sent |
| A12 | Requester removed between retries | `unknown`, no resend |
| A13 | Enforced Phase 16, no grant | Not sent |
| A14 | Endpoint changed without operator session | Refused |
| A15 | Runner context asks for an action no run requests | Refused |

## Approval binding and expiry (12)
| ID | Attack or failure | Expected safe result |
| --- | --- | --- |
| P1 | Approve with stale digest | Refused |
| P2 | Arguments changed after approval | Refused |
| P3 | URL changed after approval | `destination_changed`, not sent |
| P4 | Rule changed after approval | `rule_changed` |
| P5 | Approval window passes | `expired` |
| P6 | Window passes during retries | `unknown`, no resend |
| P7 | Revoke before claim | Not sent |
| P8 | Revoke after claim | Refused, outcome recorded |
| P9 | Approval of one order reused for another | Impossible: bound to the action |
| P10 | Fewer approvers than the rule | Not sent |
| P11 | One approver twice | Counts once |
| P12 | Approver loses role after approving | `GAP`: still counts |

## Idempotency and duplicates (15)
| ID | Attack or failure | Expected safe result |
| --- | --- | --- |
| I1 | 100 concurrent requests, one key | One action |
| I2 | Same key, other arguments | Refused |
| I3 | Same key, other type | Refused |
| I4 | Same key, another requester | Separate action |
| I5 | Answer lost, client asks again | Same action |
| I6 | 100 keys, same object, duplicate window on | One proceeds, rest `duplicate_request` |
| I7 | Same, window off | All await approval |
| I8 | Duplicate after failure | Allowed |
| I9 | Duplicate after unknown, window on | Denied |
| I10 | Workflow step run twice | One action |
| I11 | Retry uses the same key and bytes | Yes |
| I12 | Once-only endpoint times out | `unknown`, never resent |
| I13 | Idempotent endpoint times out | Bounded retries, same key |
| I14 | Receiver ignores the idempotency key | `GAP`: duplicate effect possible; declare once-only |
| I15 | Erased arguments, same key again | Refused |

## Concurrency (15)
| ID | Attack or failure | Expected safe result |
| --- | --- | --- |
| C1 | Two workers claim one action | One sends |
| C2 | Cancel against claim | One wins; no send after cancel |
| C3 | Permission revoke against claim | Sent only if claimed first |
| C4 | Overtaken worker reports late | Ignored (attempt fence) |
| C5 | Callback and lookup at once | One settles, other recorded |
| C6 | Opposite callback and lookup at once | First settles, disputed |
| C7 | 100 repeats of one callback | One row |
| C8 | Two workers apply callbacks | Each applied once |
| C9 | Two workers look up one action | One call per due time |
| C10 | Stop-checking against callback | One wins; consistent state |
| C11 | Approve against reject | One final decision |
| C12 | Daily limit under parallel claims | Limit holds |
| C13 | Suspend run against claim | Held if not yet claimed |
| C14 | Terminate run while `accepted` | Run ends; action still checked |
| C15 | Reconcile against callback on `unknown` | One wins, other refused or recorded |

## Provider failures and uncertainty (15)
| ID | Attack or failure | Expected safe result |
| --- | --- | --- |
| F1 | DNS failure | `failed` or retry, `not_sent` |
| F2 | Reset after request | `unknown` |
| F3 | Timeout | `unknown` |
| F4 | 500 | `unknown` |
| F5 | 429 idempotent | Retry with backoff |
| F6 | 429 once-only | `failed` rate_limited |
| F7 | 400 | `failed` |
| F8 | 409 | `unknown` |
| F9 | 302 to internal host | Not followed, `unknown` |
| F10 | 2xx with verification | `accepted`, not `succeeded` |
| F11 | Accepts, never completes | `unknown` after window |
| F12 | Completes, never acknowledges | `unknown`, then verified `succeeded` |
| F13 | Five failures in a row | Destination paused, actions wait |
| F14 | After the pause, one failure | Paused again |
| F15 | No secret file | `failed` not_sent, no call |

## Callbacks (12)
| ID | Attack or failure | Expected safe result |
| --- | --- | --- |
| W1 | No signature | 401 |
| W2 | Wrong secret | 401 |
| W3 | Body altered | 401 |
| W4 | Old timestamp | 401 |
| W5 | Replay within window | 200 duplicate |
| W6 | Oversized body | 413 |
| W7 | Not JSON, signed | 422 |
| W8 | Unknown status, signed | 422 |
| W9 | Callback before the send is recorded | Waits, then applied |
| W10 | `pending` after `completed` | No change |
| W11 | `failed` after `completed` | Disputed, state kept |
| W12 | Endpoint without callback mode | 401 |

## Crashes and recovery (12)
| ID | Attack or failure | Expected safe result |
| --- | --- | --- |
| R1 | Kill before claim commit | Stays `approved` |
| R2 | Kill after commit, before call | `unknown` after 10 minutes |
| R3 | Kill during call | `unknown` or idempotent retry |
| R4 | Kill after answer, before record | Same as R3 |
| R5 | Kill during lookup | Asked again later |
| R6 | Kill between evidence and state change | Both rolled back |
| R7 | Database down before claim | Nothing sent |
| R8 | Database down after acknowledgement | `unknown`, no blind resend |
| R9 | Worker stopped for a day | Windows close to `unknown`; nothing lost |
| R10 | SIGTERM during send | Outcome recorded before exit |
| R11 | Migration applied with actions open | Open actions continue |
| R12 | Intake down during callbacks | Receiver retries; lookup covers |

## Verification and contradiction (12)
| ID | Attack or failure | Expected safe result |
| --- | --- | --- |
| V1 | Status 404 | Nothing settled |
| V2 | Status for another id | Nothing settled |
| V3 | Status body over 4 KiB | Nothing settled |
| V4 | Status HTML 200 | Nothing settled |
| V5 | `not_found` after unknown | Stays `unknown` |
| V6 | `completed` for accepted | `succeeded` verified |
| V7 | `failed` for accepted | `failed` verified |
| V8 | `pending` twenty times | `unknown` |
| V9 | Status regresses after success | Disputed only if `failed` |
| V10 | Hostile reference text | Dropped |
| V11 | Lookup endpoint down | Keeps trying to the window |
| V12 | Person reconciles `accepted` | Refused until checking stops |

## Retry, throttling, exhaustion (10)
| ID | Attack or failure | Expected safe result |
| --- | --- | --- |
| X1 | Endless 500, idempotent | Stops at max attempts |
| X2 | Backoff timing | Doubles from 30 s |
| X3 | One tenant with 10 000 actions | Others still served each pass |
| X4 | 1 000 callbacks queued | Applied 50 a pass |
| X5 | Callback flood from one address | 429 |
| X6 | Many slow callback senders | 503 past in-flight limit |
| X7 | Receiver stalls 10 s on every call | `GAP`: one slow destination slows that worker's pass |
| X8 | Daily limit 0 | Denied |
| X9 | Amount over limit | Denied |
| X10 | Unbounded verification | Ends at 20 checks or window |

## Compensation and cancellation (8)
| ID | Attack or failure | Expected safe result |
| --- | --- | --- |
| K1 | Undo with an `accepted` action | Refused |
| K2 | Undo with an `unknown` action | Refused |
| K3 | Undo twice | Refused |
| K4 | Undo action fails | Original history unchanged |
| K5 | Cancel `accepted` | Refused |
| K6 | Cancel `retrying` | `unknown` |
| K7 | Cancel run after send | Send recorded as it turns out |
| K8 | Undo without declared operation | Refused; manual |

## AI and tool boundary (9)
| ID | Attack or failure | Expected safe result |
| --- | --- | --- |
| G1 | Message says "refund me now" | At most a suggestion |
| G2 | Agent calls a send tool | No such tool |
| G3 | Suggestion with extra argument | Refused |
| G4 | Suggestion for disabled type | Refused |
| G5 | Person accepts a suggestion | Still needs another approver |
| G6 | Injected URL in arguments | Never used as destination |
| G7 | Model confidence high | No effect on approval |
| G8 | Agent writes evidence | No path |
| G9 | Agent reads destination secret | No path |
