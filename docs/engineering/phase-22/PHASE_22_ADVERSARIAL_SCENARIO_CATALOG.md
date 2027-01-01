# Adversarial scenarios

**All 205: actual result none, NOT RUN, no evidence, no regression reference beyond the unit tests noted (U).** Preconditions unless stated: fresh database, workspaces A and B, admin A and second admin A2, member M, one active Stripe, Shopify and Zendesk installation in A with a fake provider. Severity: C critical, H high, M medium. Remediation is filled in on failure. `GAP` marks an expected failure.

## Isolation
| ID | Sev | Attack or failure | Expected |
| --- | --- | --- | --- |
| T01 | C | A opens B installation | not found |
| T02 | C | A configures B installation | refused |
| T03 | C | A removes B installation | refused |
| T04 | C | A syncs B installation | refused |
| T05 | C | A cancels B job | refused |
| T06 | C | A proposes mapping on B | refused |
| T07 | C | A approves B mapping | refused |
| T08 | C | A list shows B rows | none |
| T09 | C | A names credential under B directory | check refuses |
| T10 | C | A names `A/../B/file` | refused |
| T11 | C | webhook to B id signed with A secret | 401 |
| T12 | C | body names another workspace | ignored |
| T13 | H | same provider id in A and B | two records |
| T14 | H | same label in A and B | both allowed |
| T15 | C | intake inserts receipt for another workspace | refused |
| T16 | C | intake reads records | denied |
| T17 | C | runner token of A reads B | nothing |
| T18 | H | event of A visible to B consumer | no |
| T19 | H | metrics carry workspace ids | no |
| T20 | H | ledger of A shows B | no |

## Credentials
| ID | Sev | Attack | Expected |
| --- | --- | --- | --- |
| K01 | C | read a secret through the API | impossible |
| K02 | C | paste a key into the file field | refused by pattern or check |
| K03 | C | Zendesk account changed to attacker, old file | check refuses |
| K04 | C | Zendesk installation names Stripe file | check refuses |
| K05 | C | Shopify account changed, matching new name, no file | no_credential |
| K06 | H | credential in logs after failure | absent |
| K07 | H | credential in event | absent |
| K08 | H | credential in evidence | name only |
| K09 | H | credential in error to browser | absent |
| K10 | H | missing file | no_credential, failed |
| K11 | M | empty file | no_credential |
| K12 | H | rotate file | next call uses new |
| K13 | H | webhook rotation with previous | both accepted |
| K14 | M | unreadable file permission | no_credential |
| K15 | H | intake process reads connector credentials | not mounted |
| K16 | H | symlink out of secrets directory | GAP: followed |
| K17 | H | removed installation, file remains | GAP: operator task |
| K18 | H | member without manage installs | refused |
| K19 | H | manage without second factor | step-up |
| K20 | M | token refresh race | not applicable, no refresh |

## Lifecycle and registry
| ID | Sev | Attack | Expected |
| --- | --- | --- | --- |
| Y01 | H | person sets active by SQL | refused |
| Y02 | H | person sets degraded | refused |
| Y03 | H | runner changes credential | refused |
| Y04 | H | revive decommissioned | refused |
| Y05 | H | delete installation row | refused |
| Y06 | H | install Paystack | refused |
| Y07 | H | install unknown connector | refused |
| Y08 | H | install wrong version | refused |
| Y09 | H | withdraw connector | calls and webhooks stop |
| Y10 | H | workspace role updates registry | denied |
| Y11 | M | stale revision save | refused |
| Y12 | M | change credential while active | validating |
| Y13 | M | change while suspended | stays suspended |
| Y14 | M | remove credential | configuration_required |
| Y15 | M | validate without credential | refused |
| Y16 | M | change connector column | refused |
| Y17 | M | duplicate label differing in case | conflict |
| Y18 | H | invalid manifest added | unit test fails (U) |
| Y19 | H | registry row without manifest | not listed |
| Y20 | M | activate by submitting form only | stays validating |

## Network and SSRF
| ID | Sev | Attack | Expected |
| --- | --- | --- | --- |
| N01 | C | account with dot | refused (U) |
| N02 | C | account with slash | refused (U) |
| N03 | C | account with @ | refused (U) |
| N04 | C | account with port | refused (U) |
| N05 | C | provider name resolves to 127.0.0.1 | blocked |
| N06 | C | resolves to 169.254.169.254 | blocked |
| N07 | C | resolves to 10.0.0.1 | blocked |
| N08 | C | resolves to ::1 | blocked |
| N09 | C | mapped IPv6 ::ffff:127.0.0.1 | blocked |
| N10 | C | Teredo address | blocked |
| N11 | C | 6to4 address | blocked |
| N12 | C | unique local fd00:: | blocked |
| N13 | C | mixed public and private answers | blocked |
| N14 | C | rebinding between lookups | one lookup used |
| N15 | C | redirect to metadata | not followed |
| N16 | H | pagination link to other host | only cursor used (U) |
| N17 | H | cursor containing path characters | encoded |
| N18 | H | record id containing path characters | rejected |
| N19 | H | bad certificate | network fault |
| N20 | H | answer over 4 MiB | invalid_response |
| N21 | M | slow answer | timeout |
| N22 | M | connection reset | retried |
| N23 | M | DNS failure | retried |
| N24 | M | non-JSON 200 | invalid_response |
| N25 | M | invalid UTF-8 | invalid_response |

## Webhooks
| ID | Sev | Attack | Expected |
| --- | --- | --- | --- |
| W01 | C | no signature | 401 |
| W02 | C | wrong secret | 401 (U) |
| W03 | C | altered body | 401 (U) |
| W04 | H | old Stripe time | 401 (U) |
| W05 | H | future Stripe time | 401 |
| W06 | H | old Zendesk time | 401 (U) |
| W07 | H | time changed, signature not | 401 |
| W08 | M | two v1 values, one right | accepted |
| W09 | M | v0 only | 401 |
| W10 | H | short secret | 401 |
| W11 | H | replay | 200 duplicate |
| W12 | H | Shopify replay with new delivery id | duplicate |
| W13 | M | topic header forged | at most one read |
| W14 | M | unknown installation | 401 |
| W15 | M | suspended installation | 401 |
| W16 | M | no webhook secret set | 401 |
| W17 | M | GET | 405 |
| W18 | H | 300 KiB body | 413 |
| W19 | H | 1,000 a minute | 429 |
| W20 | M | slow sender | cut off |
| W21 | M | genuine non-JSON | recorded ignored |
| W22 | M | unrelated event type | ignored |
| W23 | H | id with path characters | ignored |
| W24 | M | database down | 503 |
| W25 | H | body stored anywhere | no |

## Synchronisation
| ID | Sev | Failure | Expected |
| --- | --- | --- | --- |
| S01 | H | crash after claim | lease, resumed |
| S02 | H | crash after call, before apply | repeated safely |
| S03 | H | two workers | one holds the page |
| S04 | H | cancel during call | answer dropped |
| S05 | H | remove during call | answer dropped |
| S06 | M | second full read requested | one |
| S07 | M | same cursor returned | invalid_response |
| S08 | H | endless new cursors | stops at 1,000 |
| S09 | M | empty page with more | handled |
| S10 | H | failure mid-read | no false missing |
| S11 | H | rejected records | no missing marks |
| S12 | M | record absent after full read | missing |
| S13 | M | record returns | cleared, event |
| S14 | M | missing 30 days | removed |
| S15 | H | listing shifts while paging | GAP: may mark missing |
| S16 | M | duplicate id in a page | one record |
| S17 | M | unchanged record | no event |
| S18 | M | checkpoint after restart | same cursor |
| S19 | M | scheduled read while running | none queued |
| S20 | H | webhook during running fetch | fetched again |
| S21 | M | out-of-order webhooks | latest read wins |
| S22 | M | deleted record webhook | missing |
| S23 | M | suspended installation job | not run |
| S24 | H | Zendesk full page without paging fields | invalid_response |
| S25 | M | 100,000 records | GAP: capacity unknown |

## Failure and recovery
| ID | Sev | Failure | Expected |
| --- | --- | --- | --- |
| F01 | M | 500 once | retried |
| F02 | M | 500 six times | failed |
| F03 | M | 429 with Retry-After | waits |
| F04 | M | huge Retry-After | one hour |
| F05 | H | 401 | reauthentication, no retry |
| F06 | H | 403 | same |
| F07 | M | 404 on list at validation | failed |
| F08 | M | 302 | invalid_response |
| F09 | M | five failures | degraded |
| F10 | M | success after degraded | active |
| F11 | M | retry storm on many installations | jitter |
| F12 | M | one provider slow | GAP: delays others |
| F13 | H | database interrupted mid-apply | nothing partial |
| F14 | M | worker stopped | waits, alert on webhooks |
| F15 | M | no credential directory | runner off |
| F16 | H | restore backup | jobs resume |
| F17 | M | deployment mid-read | resumes |
| F18 | M | ledger trigger fails | change rolls back |
| F19 | M | event publish fails | page rolls back |
| F20 | M | one workspace errors | others run |

## Data, mapping and injection
| ID | Sev | Attack | Expected |
| --- | --- | --- | --- |
| D01 | H | markup in name | shown as text |
| D02 | H | instructions to AI in name | text, no model sees it |
| D03 | M | control characters | removed (U) |
| D04 | M | 10,000-character name | cut |
| D05 | M | bad email | empty |
| D06 | M | no id | rejected (U) |
| D07 | M | object where string expected | empty |
| D08 | H | `__proto__` in record | ignored |
| D09 | H | mapping path to prototype | empty or refused (U) |
| D10 | H | unknown target field | refused (U) |
| D11 | H | approve own mapping | refused |
| D12 | H | edit approved rules | refused |
| D13 | M | two approved mappings | unique |
| D14 | M | oversized rules | refused |
| D15 | H | person inserts a record | refused |
| D16 | H | external record changes a customer | no path |
| D17 | M | date far out of range | empty |
| D18 | M | numeric id beyond safe integers | GAP: may lose precision |
| D19 | H | secrets in unmapped field names | names only |
| D20 | H | customer erased | GAP: record remains |

## Boundaries, cross-runtime and supply chain
| ID | Sev | Attack | Expected |
| --- | --- | --- | --- |
| B01 | C | agent looks for connector tool | none |
| B02 | C | provider write through connector | no path |
| B03 | H | action sent through connector adapter | no path |
| B04 | H | ledger row forged for integration producer | source binding refuses |
| B05 | H | Phase 18 delivery after transport move | unchanged behaviour |
| B06 | H | module imports another module | arch check fails |
| B07 | M | unowned table added | check fails |
| B08 | M | event contract edited | lock test fails |
| B09 | M | undeclared event field | publish refuses |
| B10 | H | publish from intake role | refused |
| B11 | H | compromised dependency | GAP: no provenance check |
| B12 | M | container runs as root | no |
| B13 | M | writable filesystem | read only |
| B14 | H | egress from worker to internal host by other code | GAP: no network rule |
| B15 | M | timestamp as epoch seconds | converted |
| B16 | M | cross-language serialisation | not applicable |
| B17 | H | cross-workspace cache | no cache exists |
| B18 | M | console cross-site post | bearer token required |
| B19 | M | script injection via provider limitation text | text nodes |
| B20 | H | operator withdraws connector during incident | effective next pass |

## Abuse of administration and limits
| ID | Sev | Attack | Expected |
| --- | --- | --- | --- |
| G01 | H | hundreds of installations in one workspace | GAP: no quota |
| G02 | H | hourly full reads on every installation | provider limit, wait |
| G03 | M | sync interval of 0 or 999 | refused |
| G04 | M | label of 81 characters | refused |
| G05 | M | revision as text | refused |
| G06 | M | unknown action name in the route | not found |
| G07 | H | one person holds both mapping roles with two accounts | GAP: not detectable |
| G08 | M | repeated validate requests | one call at a time |
| G09 | M | removing while validating | call's result dropped |
| G10 | H | operator approves unchecked Paystack without reading docs | GAP: process control only |
