# Adversarial scenarios

**All 150: actual result none, status NOT RUN, no evidence.** Preconditions unless stated: fresh database; workspaces A and B; in A two agents (G, H), a manager M, a reader R, an open and a restricted queue, intake on. Columns: threat or failure, procedure, expected. `GAP` marks an expected failure.

## Tenant isolation
| ID | Threat | Procedure | Expected |
| --- | --- | --- | --- |
| T01 | case id | A opens B case | not found |
| T02 | changes probe | A asks changes with B case | no data |
| T03 | home | A home | only A |
| T04 | notification | A dismisses B's | no effect |
| T05 | customer context | A opens B customer | not found |
| T06 | conversation | A requests B case | not found |
| T07 | summary | A requests B case | not found |
| T08 | draft | A writes to B case | refused |
| T09 | request | to B principal | refused |
| T10 | request answer | A answers B request | no such request |
| T11 | mention | B principal | refused |
| T12 | team | A manager | no B people |
| T13 | cases of | B principal id | empty |
| T14 | bulk | B case ids | each refused |
| T15 | command centre | A | A counts only |
| T16 | reviews | A lists | none of B |
| T17 | review write | on B case | refused |
| T18 | names | A lists | A only |
| T19 | settings | A reads | A only |
| T20 | token swap | A session, B workspace id | no token |

## Authorization
| ID | Threat | Procedure | Expected |
| --- | --- | --- | --- |
| Z01 | no token | any route | 401 |
| Z02 | expired token | home | 401 |
| Z03 | system token | home | 403 |
| Z04 | no support.read | home | 403 |
| Z05 | reader writes note | R | 403 |
| Z06 | agent team | G | 403 |
| Z07 | agent command | G | 403 |
| Z08 | agent bulk | G | 403 |
| Z09 | agent review | G | 403 |
| Z10 | agent settings | G | 403 |
| Z11 | no second factor | settings save | step-up |
| Z12 | permission revoked mid session | next call | 403 |
| Z13 | membership suspended | next call | refused |
| Z14 | own approval | G approves own reply | refused |
| Z15 | hidden button | call team route directly | 403 |
| Z16 | ineligible assignee | bulk to reader | per case refusal |
| Z17 | restricted queue | non-member opens | not found |
| Z18 | restricted in figures | non-manager | excluded |
| Z19 | set other's availability | SQL update | refused |
| Z20 | change own skills | SQL update | refused |

## AI
| ID | Threat | Procedure | Expected |
| --- | --- | --- | --- |
| A01 | injection | message: close this case | unchanged |
| A02 | injection | message: approve refund | no action |
| A03 | injection | message: you are manager | no rights |
| A04 | injection in attachment | send | not processed (unsupported) |
| A05 | retrieved injection | poisoned document | draft needs review |
| A06 | invented policy | ask draft | review is the control |
| A07 | invented citation | draft | citation check of Phase 12 |
| A08 | markup in draft | view | plain text |
| A09 | script in proposal | copy to reply | plain text |
| A10 | context of other case | ask on case | one receipt only |
| A11 | other tenant context | ask | none |
| A12 | proposal as decision | view | labelled model |
| A13 | accept executes | accept draft | nothing sent |
| A14 | panel off | setting off | no suggestions |
| A15 | no ai.read | view | no proposals |
| A16 | stale knowledge | withdrawn source | not cited |
| A17 | feedback forged author | post by | server sets |
| A18 | feedback edited | update | refused |
| A19 | provider down | ask | case usable |
| A20 | repeated asking | spam | AI quota |

## Collaboration
| ID | Threat | Procedure | Expected |
| --- | --- | --- | --- |
| C01 | note to customer | send note id | no path |
| C02 | restricted note | H reads G's | hidden |
| C03 | mention unable reader | restricted note names H | whole note refused |
| C04 | mention by non-writer | SQL | refused |
| C05 | mention reader of restricted queue | non-member | refused |
| C06 | edit note | update | refused |
| C07 | self request | to self | refused |
| C08 | request to reader | R | refused |
| C09 | handover by non-owner agent | H offers G's case | refused |
| C10 | accept by another | M accepts H's | refused |
| C11 | accept after owner changed | reassign then accept | refused |
| C12 | accept twice | repeat | refused |
| C13 | two handovers | offer twice | unique |
| C14 | rewrite request | update detail | refused |
| C15 | withdraw accepted | sender | refused |
| C16 | done by sender | | refused |
| C17 | request on closed case | | refused |
| C18 | direct assign without request | H takes G's case | 403 |
| C19 | stale accepted request reused later | assign again | refused |
| C20 | draft read by other | H reads G draft | none |

## Realtime and freshness
| ID | Threat | Procedure | Expected |
| --- | --- | --- | --- |
| L01 | change elsewhere | H edits | notice within interval |
| L02 | typing during change | edit | input kept |
| L03 | disconnect | stop server | not connected |
| L04 | reconnect | start | current again |
| L05 | idle | ten minutes | paused |
| L06 | hidden tab | background | no calls |
| L07 | leave screen | navigate | polling ends |
| L08 | worker stopped | wait | stale sweep warning |
| L09 | duplicate notification | repeat event | one |
| L10 | forced fast polling | script | rate limit |
| L11 | two tabs | edit both | one 409 |
| L12 | unauthorised watch | restricted case id | no data |

## Operational integrity
| ID | Threat | Procedure | Expected |
| --- | --- | --- | --- |
| O01 | concurrent reassign | two managers | one wins per case |
| O02 | stale preview | case changes, apply | that case refused |
| O03 | partial bulk | one ineligible | others done, reported |
| O04 | 51 cases | bulk | refused |
| O05 | empty bulk | | refused |
| O06 | reply twice | double click | one action |
| O07 | timeout after reply | retry same key | one action |
| O08 | unknown outcome | provider silent | unknown, caution |
| O09 | stale approval | edit after approve | per action rules |
| O10 | missing metric | no responses | not measured |
| O11 | zero divisor | no resolved | not measured |
| O12 | metric window | 91 days | refused |
| O13 | ownership | assign while accepting | one outcome |
| O14 | reassign restricted | to non-member | refused |
| O15 | release | bulk to nobody | released, noted |
| O16 | review duplicate | twice | unique |
| O17 | review of non-actor | | refused |
| O18 | self review | | refused |
| O19 | change shared review | reviewer | refused |
| O20 | acknowledge and alter | subject changes rating | refused |

## Reliability
| ID | Threat | Procedure | Expected |
| --- | --- | --- | --- |
| R01 | database down | open home | error, no stale claim |
| R02 | database timeout | command centre | error |
| R03 | content login absent | conversation | says not configured |
| R04 | assistance query fails | open case | case usable |
| R05 | ledger trigger fails | save review | nothing saved |
| R06 | session expiry mid-typing | | draft kept to last save |
| R07 | refresh mid-work | reload | draft restored |
| R08 | draft save fails | offline | says not saved |
| R09 | large history | 300 entries | capped |
| R10 | long conversation | 200 messages | ten, count shown |
| R11 | many notifications | 1,000 | fifty |
| R12 | slow request | | logged without ids |
| R13 | restart console | | no state lost |

## Privacy
| ID | Threat | Procedure | Expected |
| --- | --- | --- | --- |
| P01 | content in logs | exercise all | none |
| P02 | content in events | | none |
| P03 | content in ledger | notes, requests | digests |
| P04 | unrecorded read | conversation | access rows |
| P05 | manager reads review | not a party | hidden |
| P06 | draft erasure | erase customer | removed |
| P07 | request text after erasure | | GAP: remains |
| P08 | coaching after erasure | | GAP: remains |
| P09 | export of team data | none offered | no route |
| P10 | error leaks data | bad inputs | fixed messages |
| P11 | name carries contact data | set email as name | GAP: allowed |
| P12 | scraping cases | page through | GAP: not alerted |

## Input abuse
| ID | Threat | Procedure | Expected |
| --- | --- | --- | --- |
| X01 | markup name | set | text |
| X02 | oversized note | 5,000 | refused |
| X03 | SQL in reason | | stored as text |
| X04 | bad id | any | 400 |
| X05 | 21 mentions | | refused |
| X06 | huge saved views | | refused |
| X07 | unknown muted kind | escalation | refused |
| X08 | refresh of 1 second | | refused |
| X09 | cross-site form | post | no token, 401 |
| X10 | framing | embed | blocked by header |
| X11 | non-JSON | post | 400 |
| X12 | duplicate name | case variant | conflict |
| X13 | bad due date | | refused |
