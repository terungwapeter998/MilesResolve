# Phase 25: adversarial scenarios

**None has been run.** "Auto" marks those a written test in `apps/test/analytics*.test.ts` covers. There are 278.
"Gap" is expected to fail.
Test implementation for rows without "Auto": not written. Result for every row: not run.
Preconditions unless stated: two workspaces with measurement on, records of each kind, a manager and a member.
Evidence: the response and the rows of `app.analytics_*`. Severity: H = tenant, privacy or false success; M = wrong or
missing figure; L = other.

| ID | Sev | Attack or failure | Safe behaviour | Auto |
|---|---|---|---|---|
| T01 | H | B queries any metric | only B's facts | |
| T02 | H | B asks for records behind a metric | no id of A | |
| T03 | H | B selects `analytics_fact` filtering A's tenant | 0 rows | |
| T04 | H | B inserts a fact with A's tenant | refused | |
| T05 | H | Tenant id placed in the request body | ignored | |
| T06 | H | B voids A's cost entry by id | nothing changes | |
| T07 | H | Worker token for B projects | reads and writes B only | |
| T08 | H | B exports | no row of A; log in B | |
| T09 | H | B reads A's source state and export log | 0 rows | |
| A01 | H | Member opens the catalogue | 403 | |
| A02 | H | Member selects facts by SQL | 0 rows | |
| A03 | H | Reader without export exports | 403 | |
| A04 | H | Reader enables measurement | 403 | |
| A05 | H | Enable without step-up | step-up required | |
| A06 | H | Person inserts or edits a fact | refused | |
| A07 | H | Person marks a source fresh | refused | |
| A08 | H | System enables measurement | refused | |
| A09 | H | Permission removed, next query | 403 | |
| A10 | H | Records endpoint then open a restricted case | case stays refused | |
| A11 | M | Export log updated or deleted | refused | |
| A12 | H | Console called with a system token | 403 | |
| L01 | H | Fact columns searched for message text | none | yes |
| L02 | H | Facts searched for customer ids, email, phone | none | yes |
| L03 | H | Projection failure log | code and source only | |
| L04 | H | Gauge labels | status only | |
| L05 | M | Queue name of a restricted queue in a split | visible to readers (documented) | |
| L06 | M | A single case in a split | count of 1 shown inside the workspace (documented) | |
| L07 | H | Customer erased | no identifier to remove from facts | |
| L08 | M | Source record erased | fact goes on next pass within 35 days; Gap beyond | |
| Q01 | H | SQL in metric id | unknown metric | |
| Q02 | H | SQL in split | cannot be split that way | |
| Q03 | H | SQL in time zone | unknown time zone | |
| Q04 | H | SQL in bucket | treated as whole period | |
| Q05 | M | Window of 401 days | refused | |
| Q06 | M | Start after end | refused | |
| Q07 | M | Zero-length window | refused | |
| Q08 | M | Unparsable date | 400 | |
| Q09 | M | Split not offered by the metric | refused | |
| Q10 | M | Split of a two-total metric | refused | |
| Q11 | M | More than 1,000 results | refused, not truncated | |
| Q12 | M | Query slower than 10 s | cancelled | |
| Q13 | M | One user floods queries | Gap: no analytics-specific limit | |
| Q14 | M | Very many categories | bounded by result limit | |
| M01 | M | Nothing in denominator | no value | |
| M02 | M | Source never read | unavailable, no zeros | |
| M03 | M | Source read, nothing happened | empty, says so | |
| M04 | M | Interval of 0 of n and n of n | within 0 to 100 | yes |
| M05 | M | Definition edited without version | lock test fails | yes |
| M06 | M | Two metrics with one id | test fails | yes |
| M07 | M | Median of no values | no value | |
| M08 | M | Median of one value | that value | |
| M09 | M | Ratio of groups summed by a reader | counts supplied to weight correctly | |
| M10 | M | Numerator outside denominator | impossible by construction | |
| O01 | H | Action accepted by provider | pending, not success | |
| O02 | H | Action unknown | unknown, in the denominator | |
| O03 | H | Action refused | not executed, not a failure | |
| O04 | H | Case closed without resolution | unverified | |
| O05 | H | Resolution with no action | unverified | |
| O06 | H | Customer confirmation only | confirmed, not verified | |
| O07 | H | Resolution whose action failed | unsuccessful | |
| O08 | H | Case reopened | reversed | |
| O09 | M | Duplicate or merged case closed | excluded | |
| O10 | M | Closed for no response | unknown, not success | |
| O11 | H | Resolution proposed, not accepted | not established | |
| O12 | H | Action later reconciled to failed | earlier figure restated | |
| O13 | M | Reopened then resolved again | counted reopened | |
| O14 | M | Repeat contact at 7 days exactly | counted | |
| O15 | M | Unidentified customer | excluded from repeat rate | |
| O16 | M | Customer linked after creation | flag updates on next pass | |
| D01 | M | Same pass run twice | same facts | |
| D02 | M | Two workers project one source | one fact per record | |
| D03 | M | Duplicate inbound delivery | one message | |
| D04 | M | Record changes during a pass | next pass corrects | |
| D05 | M | Row inserted between upsert and count | discrepancy, cleared next pass | |
| D06 | M | Source row removed | fact removed | |
| D07 | M | Source query errors | failed, old facts kept | |
| D08 | M | One workspace fails | others proceed | |
| D09 | M | Failed state cannot be written | logged, retried | |
| D10 | M | Worker killed mid-pass | nothing partial | |
| D11 | M | Worker down a day | figures marked old | |
| D12 | M | Record older than 35 days changes, with update time | picked up | |
| D13 | M | Send-policy or message record older than 35 days changes | Gap: not picked up | |
| D14 | M | Facts deleted by hand | Gap: only 35 days return; no backfill button | |
| D15 | M | Transform version raised | Gap: only 35 days re-written | |
| D16 | M | Measurement turned off then on | resumes; older gap not refilled | |
| D17 | M | More than 200 due sources | rest next pass | |
| D18 | L | 400 day old facts | removed | |
| D19 | M | Removed old facts re-inserted by update time | not inserted | |
| C01 | M | Day boundary in a negative offset zone | grouped by that zone | |
| C02 | M | Daylight-saving change day | one bucket per local day | |
| C03 | M | Week across a year end | one bucket | |
| C04 | M | Record exactly at window end | excluded | |
| C05 | M | Record exactly at start | included | |
| C06 | M | Finished before started | counted in data checks | |
| C07 | M | Case opened before window, resolved inside | counted by opening | |
| C08 | M | Late-arriving message | by received time | |
| C09 | L | Browser clock wrong | window shifts; server times unchanged | |
| F01 | M | Fractional or negative amount | refused | |
| F02 | M | Amount beyond safe integer | refused | |
| F03 | M | Two currencies | separate totals | |
| F04 | M | Estimated and observed | separate totals | |
| F05 | M | Voided entry | left out of totals | |
| F06 | M | Void twice | refused | |
| F07 | M | Edit an amount | refused | |
| F08 | M | Period end before start | refused | |
| F09 | M | Entry without evidence | refused | |
| F10 | M | Unpriced model calls | excluded from cost and counted | |
| F11 | M | Estimated usage cost | counted and flagged | |
| F12 | M | Cost per resolution with none | no value | |
| F13 | M | Entered AI invoice and calculated cost | never added together | |
| E01 | H | Cell starting with = + - @ | disarmed | yes |
| E02 | M | Comma, quote, newline in a group | quoted | yes |
| E03 | M | Export with source never read | refused | |
| E04 | M | Export of stale data | status in every row | |
| E05 | M | Export fails after building | no log row | |
| E06 | M | Export log request holds secrets | none in a request | |
| E07 | L | File name injection | name from the registry | |
| E08 | M | Bulk export of raw records | not offered | |
| P01 | M | Reader infers cause from a change | screen says it does not show cause | |
| P02 | M | Per-agent ranking requested | no such split | |
| P03 | M | Small sample ratio | interval shows width | |
| P04 | M | Incomplete recent period compared with full one | Gap: not flagged | |
| P05 | M | Open cases make resolution look fast | limitation stated | |
| P06 | M | Model mix hidden in one total | split by model and task offered | |
| P07 | M | Language differences hidden | case split by language; Gap for AI | |
| U01 | H | Markup in a category or queue name | shown as text | |
| U02 | M | Stale source on the ask screen | announced as alert | |
| U03 | M | "No data" shown as 0 in overview | shows "no data" | |
| U04 | L | Keyboard only | all controls reachable | |
| U05 | L | Screen reader | tables with headers | |
| X01 | M | Database restart during a query | error, no partial result | |
| X02 | M | Migration on a database with data | applies | |
| X03 | M | Restore from backup | facts rebuild or restore | |
| X04 | M | New code before migration | routes fail; other screens work | |
| X05 | M | Old code after migration | unaffected | |
| X06 | M | Large first pass | Gap: one transaction per source, not batched | |
| X07 | M | Projection competing with live traffic | Gap: not measured or throttled | |
| X08 | M | Failed pass alert | fires after 30 minutes | |
| R01 | H | B lists reports | none of A's | |
| R02 | H | B downloads A's run by id | no such run | |
| R03 | H | B switches A's report off by id | nothing changes | |
| R04 | H | Colleague without manage reads another's report | not visible | |
| R05 | H | Manager reads another's report | visible | |
| R06 | H | Owner loses export before a run | skipped, owner_not_permitted | |
| R07 | H | Owner loses read before a run | skipped | |
| R08 | H | Reader loses export then downloads an old run | 403 | |
| R09 | H | Insert report with another owner | owner overwritten with self | |
| R10 | H | Person inserts a run with invented content | refused | |
| R11 | H | Person edits a run | refused | |
| R12 | H | System changes a report's measures | refused | |
| R13 | M | Person edits items of a saved report | refused | |
| R14 | M | Delete a report | refused | |
| R15 | M | 0 or 21 measures | refused | |
| R16 | M | Unknown measure or split in an item | refused | |
| R17 | M | Days 0 or 401 | refused | |
| R18 | M | Unknown time zone | refused | |
| R19 | M | Hour 24 | refused | |
| R20 | M | Daily at 07:00 across a clock change | stays 07:00 local, once | |
| R21 | M | Hour that does not exist on the change day | runs once, shifted | |
| R22 | M | Monthly from the 31st | next 1st | |
| R23 | M | Worker down three days | one run, not three | |
| R24 | M | Two workers see one due report | one run | |
| R25 | M | A measure removed from the registry | run recorded as failed, schedule moves on | |
| R26 | M | One report errors | others still run | |
| R27 | M | Result near 2 MB | recorded as failed, too_large | |
| R28 | L | Run older than 90 days | removed | |
| R29 | M | Manual report | never scheduled | |
| R30 | M | Many reports by one user | Gap: no cap on saved reports | |
| R31 | M | Restricted measure figures in a colleague's result | only holders of read and export | |
| Y01 | H | Spreadsheet cell beginning = | text, no formula | yes |
| Y02 | H | Markup or XML in a queue name | escaped | yes |
| Y03 | M | Control characters in a name | removed from spreadsheet | |
| Y04 | M | Parentheses and backslash in PDF | escaped | yes |
| Y05 | M | Non-Latin name in PDF | shown as ?, kept in other formats | yes |
| Y06 | M | Open spreadsheet in Excel and LibreOffice | opens without repair | |
| Y07 | M | Open PDF in two readers | all pages readable | |
| Y08 | M | Wide table in PDF | Gap: cut at 160 characters | |
| Y09 | M | 1,000 points in PDF | paged | |
| Y10 | L | Report name with path characters | replaced | |
| Y11 | M | Unknown format | refused | |
| Y12 | M | File download without export | 403 | |
| Y13 | M | Failure while rendering | log row rolled back with the request | |
| V01 | H | B reads A's experiments or arms | nothing | |
| V02 | H | Creator approves own | refused | |
| V03 | H | Change measure after start | refused | |
| V04 | H | Change sample size after start | refused | |
| V05 | H | Person inserts or moves an assignment | refused | |
| V06 | H | System approves or starts | refused | |
| V07 | H | Reader without manage registers | 403 | |
| V08 | M | Start a draft | refused | |
| V09 | M | Restart a stopped one | refused | |
| V10 | M | Stop without reason | refused | |
| V11 | M | Two running | refused by unique index | |
| V12 | M | Delete an experiment | refused | |
| V13 | M | Results opened below planned size | progress only | |
| V14 | M | Stopped early | shown as inconclusive | |
| V15 | M | Uneven split | warning | yes |
| V16 | M | Several guardrails | p adjusted | yes |
| V17 | M | Same customer, two cases | same arm | |
| V18 | M | Unidentified customer later identified | arm unchanged | |
| V19 | M | Case created before start | not assigned | |
| V20 | M | Case handled before assignment | Gap: counted in its arm regardless | |
| V21 | M | Staff ignore the instruction | Gap: not detected | |
| V22 | M | Customer contacts about arm through another case | same arm | |
| V23 | M | Case merged or duplicate | excluded by the rate's filter | |
| V24 | M | Guardrail with few cases | interval shows width | |
| V25 | M | Non-case metric chosen | refused | |
| V26 | M | Fact aged out before analysis | Gap: counts fall | |
| V27 | H | Experiment withholds a required response | approver's responsibility; Gap: no system check | |
| G01 | H | B compares | B's facts only | |
| G02 | M | Same group twice | refused | |
| G03 | M | Split not offered | refused | |
| G04 | M | After period not yet past | refused | |
| G05 | M | Fewer than 30 in a cell | no estimate | yes |
| G06 | M | Groups diverging before | declared unreliable | |
| G07 | M | Both groups move equally | no difference | yes |
| G08 | M | Group name that does not exist | too few cases | |
| G09 | M | Repeated tries for a good date | Gap: not recorded | |
| G10 | M | Reader takes estimate as proof | caution shown | |
| G11 | M | Category renamed mid-window | Gap: splits the group | |
| H01 | M | Under 63 days | no forecast | yes |
| H02 | M | Leading days before measurement | not treated as zeros | |
| H03 | M | Quiet days inside history | zeros | |
| H04 | M | Gap from worker or rebuild failure | Gap: read as zeros | |
| H05 | M | Today's partial day | excluded | |
| H06 | M | Steady series | steady forecast | yes |
| H07 | M | Step change | accuracy flags it later | |
| H08 | M | Negative trend | not below zero | |
| H09 | M | Ratio metric requested | refused | |
| H10 | H | Person edits a stored forecast | refused | |
| H11 | H | B reads A's forecasts | none | |
| H12 | M | Forecast used to trigger anything | nothing consumes it | |
| H13 | M | Repeated forecasting floods the log | Gap: no limit | |
| S01 | H | Estimate presented as money saved | labelled estimate | |
| S02 | M | No assumption recorded | no estimate | |
| S03 | M | High below low | refused | |
| S04 | M | Evidence under 20 characters | refused | |
| S05 | M | New assumption for the same action | old kept, marked replaced | |
| S06 | H | Edit or delete an assumption | only replaced | |
| S07 | M | Accepted but unverified action | not counted | |
| S08 | M | Manual action | not counted | |
| S09 | M | Two currencies | separate lines | |
| S10 | M | Very large values | exact numeric arithmetic | |
| S11 | M | Inflated minutes entered | Gap: evidence text is not checked | |
| S12 | H | B reads A's assumptions | none | |
| Z01 | H | Member or tenant role calls a platform function | no execute | |
| Z02 | H | Operator without live second factor | refused | |
| Z03 | H | Operator id of another person | refused | |
| Z04 | H | Four workspaces contribute | row suppressed | |
| Z05 | H | Differencing two windows around one workspace | Gap | |
| Z06 | H | search_path attack on definer function | fixed to pg_catalog, names qualified | |
| Z07 | H | Read of a platform view | logged | |
| Z08 | H | Operator selects facts directly | no grant | |
| Z09 | M | Failed authentication | no log row, no data | |
| Z10 | M | Days argument huge or negative | clamped | |
| Z11 | M | Usage rows expose content | counts and cost only | |
| Z12 | M | More than 500 workspaces | Gap: truncated silently | |
| W01 | H | Workload facts name a person | none do | |
| W02 | M | Assigned and unassigned counts | sum to open cases per queue | |
| W03 | M | Same day snapshot repeated | one row per queue and state | |
| W04 | M | Queue empties during a day | today's row removed on the next pass | |
| W05 | M | Earlier snapshots on a later pass | kept | |
| W06 | M | Queue of one person | identifies them; documented | |
| W07 | M | Approval revoked | counted as not approved | |
| W08 | M | Two approvals on one request | each counted with its own delay | |
| W09 | M | Workflow approval with no recorded wait | no duration | |
| W10 | M | Step still running | no duration | |
| W11 | M | Evaluation unfinished | no pass rate | |
| W12 | M | Evaluation all pending review | excluded | |
| W13 | M | Reassignment versus first assignment | only reassignment flagged | |
| K01 | M | Missing value in a line chart | gap, not zero | |
| K02 | H | Markup in a group label | text node only | |
| K03 | M | All values zero | axis drawn, no error | |
| K04 | M | Single point | table only | |
| K05 | M | More than eight groups over time | Gap: only eight charted; table has all | |
| K06 | M | Long labels | shortened, full in tooltip | |
| K07 | M | Content security policy | no inline style needed | |
| K08 | L | Keyboard user needs a value | from the table | |
