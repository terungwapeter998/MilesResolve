# Defect register

States: OPEN → FIXED → TESTED (a test exercises it) → VERIFIED (checked by someone other than the fixer). "R" = found by running, "C" = found by reading code (auditor agent, not yet reproduced).

## Found by running
| ID | Sev | Defect | Found | State |
|---|---|---|---|---|
| 001 | P0 | a fresh install failed at governance/002 (operation type inserted without operator) | R | TESTED (all migrations apply) |
| 002 | P0 | `GET //[` with no login ended the console process | C→R | TESTED (apps/test/edge.test.ts) |
| 003 | P3 | console and API logged nothing when the recovery gate could not read the database | R | TESTED |
| 004 | P3 | stale tests: delivery states, event v2, receipts, worker under hold, provider boundary; one type error | R | TESTED |
| 005 | P2 | migration policy gate fails: 79 annotations missing | R | OPEN |

| 006 | P2 | claim, cancel, release and complete reported success while changing nothing | R | TESTED (console sweep) |
| 007 | P2 | a person who may read cases but not work them got an error page (aborted transaction) | R | TESTED |
| 008 | P3 | replaying an unknown webhook delivery answered 500 | R | TESTED |
| 009 | P3 | 17 ledger, integration and retention tables had no recorded owner; console routes added since Phase 14 had no permission test | R | TESTED |
| 009a | P3 | database suites had not been kept up: catalogue snapshots, permission lists, an agent answer shape | R | TESTED (all rerun) |

| 009b | P1 | no webhook endpoint could ever be created: the address check used a repetition PostgreSQL refuses | R | TESTED (run_phase30_tests.py) |

Fixed since the tables below were written (their State column is superseded by this list): 020, 021, 028, 029, 052, 057, 074,
076 (delivery half), 051 are TESTED by run_phase30_tests.py (051: the stored opening plan, not yet an invoice run end to
end). 040, 050, 053, 054 are FIXED and not yet exercised by a test. 072 and 073 are TESTED (run_move_tests.py, two databases);
010 and 011 are FIXED with the configuration suite passing (22/0), neither attack case written as a test; 070 and 071 are
FIXED in the scripts and only syntax-checked (no Docker drill yet). 030, 031, 033, 034, 077 are FIXED without a test of their
own (034 not clicked through in a browser). 032 is the documented default: trusting a forwarded address with no proxy in front
would let anyone choose their own rate limit, so MR_TRUST_PROXY=1 stays an operator's switch.

## Found by the voice programme's Phase 0 discovery, and later fixes
| ID | Sev | Defect | Found | State |
|---|---|---|---|---|
| 082 | P1 | merging two customer records lost a withdrawal of contact | C | FIXED, not run |
| 083 | P1 | the approved-draft reply path ignored withdrawal, restriction and takeover (widens 023) | C | FIXED, not run |
| 084 | P2 | five database suites were not CI steps, so the CI gate fails | R | FIXED, not run |
| 085 | P3 | an outage of the public API raised no alert | C | FIXED, not run |

FIXED and not yet run, after the last test run: 022, 023, 025, 026, 041, 042, 043, 044, 056, 058, 059, 060, 062, 063, 065, 078.
Still open: 005, 024, 027, 055, 061, 064, 075, 079, 080, 081.

## Configuration and authorization (automated review)
| 010 | P2 | managed-workflow guard passes when the caller cannot read the definitions | C | OPEN |
| 011 | P2 | deployment uses the risk level stored earlier, skipping two-person approval | C | OPEN |

## Database security
| 020 | P1 | webhook dispatch and purge role sees no rows (no policy): nothing is ever sent or removed | C | OPEN |
| 021 | P1 | governance holds do not stop purge of summaries, caches, suggestions | C | OPEN |
| 022 | P2 | approvals by removed or demoted approvers still release actions | C | OPEN |
| 023 | P2 | "no replies" restriction not applied on the reply-action path | C | OPEN |
| 024 | P2 | commercial plan approver may write the plan's limits | C | OPEN |
| 025 | P3 | any session may write a ledger verification result | C | OPEN |
| 026 | P3 | expired evidence erasable without evidence.govern | C | OPEN |
| 027 | P3 | privacy step can be set "verified" by hand | C | OPEN |
| 028 | P3 | sandbox usable while its parent is suspended | C | OPEN |
| 029 | P3 | webhook residency not rechecked at send time | C | OPEN |

## Web surfaces
| 030 | P2 | console reads up to 8 MB before checking the token | C | OPEN |
| 031 | P2 | behind the proxy the public API has one rate limit for everyone | C | OPEN |
| 032 | P2 | sign-in limits shared by all users in the default proxy setup | C | OPEN |
| 033 | P3 | crafted email header stalls the event loop | C | OPEN |
| 034 | P3 | OAuth consent link never opens the consent screen | C | OPEN |

## AI
| 040 | P1 | watchdog can kill the worker during billable model calls | C | OPEN |
| 041 | P2 | processing restriction skipped on cache hits and multi-message summaries | C | OPEN |
| 042 | P3 | 42501 refusal leaves an AI task retrying forever | C | OPEN |
| 043 | P3 | any 503 treated as "not accepted": retried, cost lost | C | OPEN |
| 044 | P3 | link check on model output is a substring test | C | OPEN |

## Regions, moves, recovery, deployment
| 070 | P1 | standby never streams (certificate path), yet reports "following the primary" | C | OPEN |
| 071 | P1 | restore leaves the public API running before the recovery hold exists | C | OPEN |
| 072 | P1 | move cutover can leave a workspace served in both regions | C | OPEN |
| 073 | P1 | move copy fails on shared platform catalogues, after committing | C | OPEN |
| 074 | P1 | legal holds do not stop the chat reply and derived content purges (with 021) | C | OPEN |
| 075 | P2 | move renumbers sequence values other rows store | C | OPEN |
| 076 | P2 | moved, suspended or terminated workspaces still receive webhooks from the source | C | OPEN |
| 077 | P2 | restore loses REVOKE TEMPORARY, weakening a registry guard | C | OPEN |
| 078 | P2 | lifecycle journal omits restrictions and consent withdrawals | C | OPEN |
| 079 | P2 | a moved workspace's data stays at the source for good | C | OPEN |
| 080 | P3 | failed move comparison has no cleanup path | C | OPEN |
| 081 | P3 | provider events are not moved with payments | C | OPEN |

## Billing and workflow
| 050 | P1 | Paystack abandoned checkout marked failed; second checkout can double charge | C | OPEN |
| 051 | P1 | plan change re-prices the whole closed period | C | OPEN |
| 052 | P1 | pending_payment subscription has no limits | C | OPEN |
| 053 | P1 | a second undo run repeats undo steps that already succeeded | C | OPEN |
| 054 | P1 | a later decision step accepts an earlier step's answer | C | OPEN |
| 055 | P2 | usage finishing after period close is never billed | C | OPEN |
| 056 | P2 | removing a service account bills a phantom seat | C | OPEN |
| 057 | P2 | withdrawing an unpaid subscription locks the workspace | C | OPEN |
| 058 | P2 | superseded plan versions can be bought | C | OPEN |
| 059 | P2 | late success on a failed payment can be lost | C | OPEN |
| 060 | P3 | one bad subscription stops billing for all | C | OPEN |
| 061 | P3 | unanswered Stripe start cannot be confirmed | C | OPEN |
| 062 | P3 | partial credit tax can drift by minor units | C | OPEN |
| 063 | P3 | replies via app.action not metered | C | OPEN |
| 064 | P3 | 50-event cap can drop a real payment notice | C | OPEN |
| 065 | P3 | voiding the only overdue invoice does not lift suspension | C | OPEN |
