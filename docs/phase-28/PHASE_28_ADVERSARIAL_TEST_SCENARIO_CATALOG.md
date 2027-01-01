# Adversarial scenario catalogue

**None executed.** 50 categories, 6 scenarios each: 300. Each row gives the attack or condition and the required result. For all rows: *preconditions* two workspaces A and B on a throwaway database, a published test plan, provider calls stubbed; *method* drive through HTTP or CLI, then inspect rows; *security invariant* no cross-workspace effect or disclosure; *observability* ledger or log entry without secrets; *evidence* the test name and output, to be recorded as `E-<ID>`; *pass* the stated result and invariant hold. "Gap" marks expected failures of scope.

| ID | Attack or condition | Required result |
|---|---|---|
| **01 Tenant commercial isolation** | | |
| 01.1 | A reads B's invoice by id | empty |
| 01.2 | A lists subscriptions | own only |
| 01.3 | A reads B's usage events | none |
| 01.4 | A requests payment of B's invoice | refused "nothing to pay" |
| 01.5 | A session without principal selects invoices | none |
| 01.6 | A queries commercial.account | permission denied |
| **02 Account ownership** | | |
| 02.1 | Link a workspace already linked | unique violation |
| 02.2 | Workspace inserts account_tenant | denied |
| 02.3 | Create account without operator session | refused |
| 02.4 | Change billing email without changed_by | refused |
| 02.5 | Delete account | refused |
| 02.6 | Move workspace to another account | no grant; refused |
| **03 Commercial admin authorization** | | |
| 03.1 | Member without commercial.read opens screen | 403 |
| 03.2 | Read-only member subscribes | 403 |
| 03.3 | manage without second factor | step-up demanded |
| 03.4 | requested_by another person | row security refuses |
| 03.5 | Revoked member's session requests | refused |
| 03.6 | Operator command with expired session | refused |
| **04 Subscription creation** | | |
| 04.1 | Subscribe to a draft plan | refused |
| 04.2 | Subscribe to a retired plan | refused |
| 04.3 | Subscribe twice concurrently | one request open |
| 04.4 | Subscribe with no account | refused with reason |
| 04.5 | Second live subscription inserted | unique violation |
| 04.6 | Worker inserts state active | refused |
| **05 State transitions** | | |
| 05.1 | cancelled → active | refused |
| 05.2 | expired edited | refused |
| 05.3 | active → trialing | refused |
| 05.4 | Change tenant_id | refused |
| 05.5 | Operator change without changed_by | refused |
| 05.6 | Delete subscription | refused |
| **06 Renewal** | | |
| 06.1 | Period ends | one renewal invoice |
| 06.2 | Two workers roll together | one invoice |
| 06.3 | Worker down three periods | three invoices in turn |
| 06.4 | Recovery hold active | nothing rolls |
| 06.5 | Plan retired before renewal | renews same version |
| 06.6 | Crash mid-roll | nothing half-written |
| **07 Cancellation** | | |
| 07.1 | Cancel active | stays until period end |
| 07.2 | Resume before end | continues |
| 07.3 | Cancel unpaid | cancelled, draft voided |
| 07.4 | Cancel twice | same result |
| 07.5 | Cancel with overage | final invoice |
| 07.6 | Cancel during trial | no fee |
| **08 Upgrade and downgrade** | | |
| 08.1 | Upgrade mid-period | prorated once |
| 08.2 | Downgrade | applied at end, no charge |
| 08.3 | Upgrade, downgrade, upgrade | no free time or double charge |
| 08.4 | Change currency | refused |
| 08.5 | Downgrade below member count | members kept, invites refused |
| 08.6 | Upgrade while past due | refused |
| **09 Price versioning** | | |
| 09.1 | Edit published price | refused |
| 09.2 | Add limit to published plan | refused |
| 09.3 | Author publishes own plan | refused |
| 09.4 | Delete version | refused |
| 09.5 | Subscribe to older published version | accepted (gap: confirm intended) |
| 09.6 | New version published | existing subscriber unchanged |
| **10 Currency** | | |
| 10.1 | Lowercase currency | rejected |
| 10.2 | Provider answers other currency | exception, unpaid |
| 10.3 | Payment currency differs from invoice | refused |
| 10.4 | Zero-decimal currency display | no decimals |
| 10.5 | Three-decimal currency display | three decimals |
| 10.6 | Provider rejects currency | payment failed |
| **11 Financial arithmetic** | | |
| 11.1 | Amount above 2^53 | stored exactly |
| 11.2 | Negative price | rejected |
| 11.3 | Decimal price in plan file | rejected |
| 11.4 | Overflow of bigint | error, no wrap |
| 11.5 | Total differs from lines | cannot finalise |
| 11.6 | Zero-price plan | paid at finalisation, active |
| **12 Rounding** | | |
| 12.1 | Half unit proration | up |
| 12.2 | Just below half | down |
| 12.3 | Change at period start | full difference |
| 12.4 | Change at period end | zero, no invoice |
| 12.5 | One unit over allowance | one block |
| 12.6 | Exactly on block boundary | exact blocks |
| **13 Billing-period boundaries** | | |
| 13.1 | Anchor 31 January | 28 Feb, 31 Mar |
| 13.2 | Leap day anchor yearly | 28 Feb next year |
| 13.3 | Event at period end instant | next period |
| 13.4 | Use after end before roll | counted in next period |
| 13.5 | DST change | UTC unaffected |
| 13.6 | Clock moves back | no period reopened |
| **14 Invoice finalization** | | |
| 14.1 | Worker finalises without auto-finalise | stays draft |
| 14.2 | Finalise twice | one number |
| 14.3 | Concurrent finalisations | consecutive numbers |
| 14.4 | Rolled-back finalisation | no gap |
| 14.5 | Insert invoice already open | forced to draft |
| 14.6 | Mark open invoice paid directly | refused |
| **15 Invoice correction** | | |
| 15.1 | Edit total | refused |
| 15.2 | Edit line of final invoice | refused |
| 15.3 | Delete invoice | refused |
| 15.4 | Void paid invoice | refused |
| 15.5 | Void open invoice | keeps number |
| 15.6 | Edit period | refused |
| **16 Payment initiation** | | |
| 16.1 | Pay draft invoice | refused |
| 16.2 | Pay twice quickly | one attempt |
| 16.3 | Client supplies amount | ignored |
| 16.4 | Unconfigured provider | refused |
| 16.5 | Console role inserts payment | denied |
| 16.6 | Crash after insert | becomes unknown after 10 minutes |
| **17 Callback security** | | |
| 17.1 | No signature | 422 |
| 17.2 | Wrong signature | bad_signature, no change |
| 17.3 | Body altered | bad_signature |
| 17.4 | Oversize body | 413 |
| 17.5 | Unknown payment id | accepted reply, nothing stored |
| 17.6 | Forged "success" with valid-looking ids | nothing confirmed |
| **18 Replay** | | |
| 18.1 | Same notice twice | one stored |
| 18.2 | Old Stripe timestamp | rejected |
| 18.3 | Replay after paid | nothing changes |
| 18.4 | Replay of another payment's signature | rejected |
| 18.5 | Forged copy first with same event id | real one still stored |
| 18.6 | 51st notice | dropped; status check still settles |
| **19 Duplicate payment** | | |
| 19.1 | Two attempts concurrently | unique violation on second |
| 19.2 | Manual while provider pending | refused |
| 19.3 | Failed then late success | confirmed once |
| 19.4 | Both attempts succeed at provider | overpaid exception |
| 19.5 | Same provider reference twice | unique violation |
| 19.6 | Retry with same Stripe key | same session |
| **20 Timeout** | | |
| 20.1 | Start times out (Paystack) | unknown, checked by reference |
| 20.2 | Start times out (Stripe) | unknown, exception for operator |
| 20.3 | Connection refused | failed, may retry |
| 20.4 | Status times out | unchanged |
| 20.5 | Provider 500 on start | unknown |
| 20.6 | Provider 400 on start | failed |
| **21 Provider reconciliation** | | |
| 21.1 | Notice never arrives | found by polling |
| 21.2 | Amount short | exception |
| 21.3 | Amount over | exception |
| 21.4 | Unsettled a week | payment_stale |
| 21.5 | Provider refund not recorded | gap: not detected |
| 21.6 | Chargeback | gap: not detected |
| **22 Refund and credit** | | |
| 22.1 | Self-approve credit | refused |
| 22.2 | Credit above total | refused |
| 22.3 | Two credits together above total | second refused |
| 22.4 | Credit on draft | refused |
| 22.5 | Edit approved credit | refused |
| 22.6 | Refund record on unconfirmed payment | refused |
| **23 Entitlement creation** | | |
| 23.1 | Workspace inserts grant | denied |
| 23.2 | Unapproved grant | no effect |
| 23.3 | Self-approved grant | refused |
| 23.4 | Grant end before start | rejected |
| 23.5 | Hard limit on messages_received | refused |
| 23.6 | Unknown entitlement key | foreign key refuses |
| **24 Revocation** | | |
| 24.1 | Revoke grant | immediate |
| 24.2 | Grant expires | plan applies |
| 24.3 | Suspension | new AI tasks denied |
| 24.4 | Cancellation at end | enforceable zero |
| 24.5 | Reading after suspension | allowed |
| 24.6 | Inbound after cancellation | accepted |
| **25 Precedence** | | |
| 25.1 | Grant above plan | grant |
| 25.2 | Grant below plan | grant (intended restriction) |
| 25.3 | Two grants | largest |
| 25.4 | Unlimited grant | unlimited |
| 25.5 | Grant while suspended | suspension wins; grant ignored |
| 25.6 | No plan limit for key | not limited |
| **26 Cache invalidation** | | |
| 26.1 | Plan change then invite | new limit at once |
| 26.2 | Screen left open | refresh shows current |
| 26.3 | Suspension mid-queue | queued tasks already reserved proceed |
| 26.4 | Recovery of restored copy | computed from restored rows |
| 26.5 | Long transaction | sees its snapshot only |
| 26.6 | No in-process cache | verified by source |
| **27 Usage ingestion** | | |
| 27.1 | Client posts usage | no route |
| 27.2 | mr_app inserts usage_event | denied |
| 27.3 | mr_app calls record_usage | denied |
| 27.4 | Message stored | one event |
| 27.5 | Rejected message | none |
| 27.6 | Transaction rolls back | no event |
| **28 Deduplication** | | |
| 28.1 | Same provider message id | one event |
| 28.2 | Operation re-marked succeeded | one |
| 28.3 | AI task rerun | one |
| 28.4 | Same ids in two workspaces | independent |
| 28.5 | Redelivered domain event | none extra |
| 28.6 | Attempt retried | tokens per attempt |
| **29 Corrections** | | |
| 29.1 | Below zero | refused |
| 29.2 | No reason | refused |
| 29.3 | Correct a correction | refused |
| 29.4 | Update event | refused |
| 29.5 | Delete event | refused |
| 29.6 | Other workspace's event id | refused |
| **30 Meter versioning** | | |
| 30.1 | New version events | gap: sums ignore version |
| 30.2 | Source column renamed | migration must update triggers |
| 30.3 | New task kind | counted as ai_tasks |
| 30.4 | Trigger disabled | drift not detected: gap |
| 30.5 | History after change | unchanged |
| 30.6 | Unknown meter in plan | refused |
| **31 Aggregation** | | |
| 31.1 | Invoice equals sum of events | yes |
| 31.2 | Counter altered by superuser | drift exception |
| 31.3 | Corrections included | yes |
| 31.4 | Trial usage | not charged |
| 31.5 | Late success after billing | recorded, not charged |
| 31.6 | Yearly period | whole year summed |
| **32 Quota enforcement** | | |
| 32.1 | Invite over seats | 409 |
| 32.2 | Reactivate over seats | 409 |
| 32.3 | Install over connectors | 409 |
| 32.4 | AI over limit | denied, message kept |
| 32.5 | Soft limit exceeded | allowed, charged |
| 32.6 | No subscription | unlimited |
| **33 Concurrent reservation** | | |
| 33.1 | Two at 999/1000 | one allowed |
| 33.2 | 100 at 90/100 | ten allowed |
| 33.3 | Two invites at last seat | one |
| 33.4 | Two connectors at last | one |
| 33.5 | Duplicate task insert | one reservation |
| 33.6 | Deadlock probe across meters | none |
| **34 Reservation expiry** | | |
| 34.1 | Task fails | place returned |
| 34.2 | Task denied later | returned |
| 34.3 | Task stuck | held: gap |
| 34.4 | Failed then succeeds | taken again |
| 34.5 | Release across period roll | original period |
| 34.6 | Release twice | once |
| **35 Overage** | | |
| 35.1 | At allowance | no line |
| 35.2 | Priced block | correct |
| 35.3 | Unpriced soft | no line |
| 35.4 | Unlimited | no line |
| 35.5 | Final period | charged |
| 35.6 | Reproduce from provenance | equal |
| **36 Adjustment abuse** | | |
| 36.1 | One operator credits | impossible |
| 36.2 | One operator marks paid manually | possible: gap, ledgered |
| 36.3 | Manual payment without note | refused |
| 36.4 | Void to avoid payment | ledgered |
| 36.5 | Correct usage to zero | ledger: gap, no producer for corrections |
| 36.6 | Alter ledger | verification detects |
| **37 Trial abuse** | | |
| 37.1 | Second trial after cancel | none |
| 37.2 | Second workspace same account | none |
| 37.3 | Concurrent trials same account | one |
| 37.4 | New account by user | not possible |
| 37.5 | Extend trial by plan change | period unchanged |
| 37.6 | Trial end unpaid | past due |
| **38 Promotion abuse** | | |
| 38.1 | Submit a coupon | no such input |
| 38.2 | Stack grants | largest only |
| 38.3 | Expired grant | ignored |
| 38.4 | Future grant | ignored |
| 38.5 | Rewrite grant dates | no grant to update |
| 38.6 | Renew grant silently | new two-person grant |
| **39 Reporting** | | |
| 39.1 | Used figure | equals enforcement counter |
| 39.2 | Draft totals shown to workspace | not listed |
| 39.3 | Estimate shown as invoice | no estimates shown |
| 39.4 | Mixed currencies summed | never |
| 39.5 | Gauges | counts only, no tenant ids |
| 39.6 | Operator lists | no message content |
| **40 Record tampering** | | |
| 40.1 | App role updates invoice | denied |
| 40.2 | Worker changes amount | refused |
| 40.3 | Change payment amount | refused |
| 40.4 | Rewrite provider_ref | refused |
| 40.5 | Rewrite exception detail | refused |
| 40.6 | Superuser edit | ledger mismatch |
| **41 Cross-tenant API** | | |
| 41.1 | Forged tenant in body | ignored |
| 41.2 | Guess invoice lines id | empty |
| 41.3 | Other tenant token | signature fails |
| 41.4 | Change to other's plan key | plans are shared; price list only |
| 41.5 | Pay id of other tenant | refused |
| 41.6 | CSRF post | refused by console protections |
| **42 Privileged operator compromise** | | |
| 42.1 | Stolen password only | second factor needed |
| 42.2 | Publish alone | refused |
| 42.3 | Auto-finalise on | ledgered |
| 42.4 | Suspend many workspaces | possible, ledgered |
| 42.5 | Read messages via commercial tools | none |
| 42.6 | Disable ledger producer | itself recorded |
| **43 Provider outage** | | |
| 43.1 | Provider down | invoices still drafted |
| 43.2 | Down on the due date | suspended next day; payment or voided invoice restores |
| 43.3 | Recovery | pending ones settle |
| 43.4 | Slow answers | bounded by timeout |
| 43.5 | Secret missing | notices wait |
| 43.6 | Secret rotated | old notices fail; polling settles |
| **44 Database interruption** | | |
| 44.1 | Down during intake | 503, provider retries |
| 44.2 | Down mid-roll | rolled back |
| 44.3 | Down after provider start | unknown later |
| 44.4 | Failover | no duplicate invoice |
| 44.5 | Disk full | writes fail, none partial |
| 44.6 | Lock timeout on counter | write retried by caller |
| **45 Event failure** | | |
| 45.1 | Bus down | metering unaffected |
| 45.2 | Consumer replay | no extra usage |
| 45.3 | Poisoned event | billing unaffected |
| 45.4 | Ledger sealer down | intake queues |
| 45.5 | Ledger producer disabled | billing continues |
| 45.6 | Subscription or invoice changes | one event and at most one notice; rolled-back change announces nothing |
| **46 Workflow interruption** | | |
| 46.1 | Run fails | not metered |
| 46.2 | Run cancelled | not metered |
| 46.3 | Run resumed and succeeds | once |
| 46.4 | Suspended subscription mid-run | run continues |
| 46.5 | AI step over quota | step handles denial: verify |
| 46.6 | Send step over soft limit | sends |
| **47 Recovery and replay** | | |
| 47.1 | Restore then start | billing held |
| 47.2 | Invoices after restore point | lost: reconcile with provider |
| 47.3 | Number reuse after restore | possible: check before release |
| 47.4 | Payment confirmed after restore point | polled again |
| 47.5 | Release hold | resumes without duplicates |
| 47.6 | Replayed notices | idempotent |
| **48 Retention and legal hold** | | |
| 48.1 | Erase a message | usage stays, no content |
| 48.2 | Terminate workspace | commercial records kept |
| 48.3 | Erase billing contact | gap: no procedure |
| 48.4 | Retention purge | never touches commercial |
| 48.5 | Legal hold | no effect needed |
| 48.6 | Provider notice ageing | gap: no purge |
| **49 High-volume metering** | | |
| 49.1 | Burst 1,000 messages | all counted |
| 49.2 | Hot counter | latency measured |
| 49.3 | Detect at scale | bounded time |
| 49.4 | Period sum at scale | uses index |
| 49.5 | Payment notice flood | rate limited |
| 49.6 | Request flood | one open per kind |
| **50 Concurrent commercial changes** | | |
| 50.1 | Cancel during roll | consistent |
| 50.2 | Upgrade during roll | one outcome |
| 50.3 | Pay during void | refused or exception |
| 50.4 | Credit and payment together | paid once |
| 50.5 | Publish and retire together | one wins |
| 50.6 | Two operators finalise | one number |
| **51 Tax** | | |
| 51.1 | Finalise with no rate | refused, draft unchanged, no number used |
| 51.2 | Approve own rate | refused |
| 51.3 | 7.5% of 1,000 units | 75; total 1,075 |
| 51.4 | Rate changes between draft and issue | issue-day rate |
| 51.5 | Exempt without evidence | refused |
| 51.6 | Auto-finalise with no rate | period still rolls, draft remains |
| **52 Revenue recognition** | | |
| 52.1 | Fee across two months | shares add to the fee, tax excluded |
| 52.2 | Yearly fee | twelve or thirteen months, exact sum |
| 52.3 | Credit after a closed month | closed month unchanged |
| 52.4 | Void after partial credit | nets to zero |
| 52.5 | Edit a revenue entry | refused |
| 52.6 | Usage on renewal invoice | month the usage period ended |
