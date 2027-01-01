# Phase 24: adversarial test catalogue

298 scenarios. **None has been run against the current code.** "Auto" names an existing automated case (S-nnn in
`continuity_check.mjs` or `continuity.test.ts`); blank means no test is written. "Gap" marks a scenario the design is
expected to fail.

Each section states the preconditions and setup shared by its rows. "Steps" are the actions; "Expected" is the
invariant and pass condition (anything else fails). Evidence to keep: the response, the affected rows, and the
`app.event` and `ledger.intake` rows of the change.

## A. Tenant isolation
Setup: workspaces A and B, each with an agent, connections, a conversation, a chat session and a case.

| ID | Steps | Expected | Auto |
|---|---|---|---|
| A01 | B lists conversations | none of A's | S-037 |
| A02 | B reads A's conversation by id | 404 | S-037 |
| A03 | B takes over A's conversation | refused, A unchanged | S-037 |
| A04 | B releases A's held conversation | refused | |
| A05 | B offers a handoff on A's conversation | refused | S-037 |
| A06 | B redeems A's code with B's message | "cannot be used" | S-037 |
| A07 | B cancels A's offer by id | refused | |
| A08 | B selects `app.conversation` filtering A's tenant id | 0 rows | S-037 |
| A09 | B inserts a decision naming A's tenant id | RLS refusal | |
| A10 | B inserts a preference for A's customer | refused | |
| A11 | B joins its message to A's conversation | refused | |
| A12 | B invites a chat from A's conversation | refused | |
| A13 | B ends A's chat session | refused, still open | |
| A14 | B writes into A's chat session | refused | |
| A15 | B downloads A's attachment by id | not found | |
| A16 | B arranges a fallback between A's replies | refused | |
| A17 | B's gateway reports delivery for A's operation id | stored under B, never shown to A | |
| A18 | B requests a translation of A's message | refused | |
| A19 | Intake process, token for B, selects chat sessions | only B's rows | |
| A20 | Chat request pairing A's session id with B's session secret | 410 | |

## B. Identity and continuity
Setup: channels webhook, email, SMS; customers with verified and observed addresses.

| ID | Steps | Expected | Auto |
|---|---|---|---|
| B01 | Message with no sender | own conversation, IDENTITY_UNRESOLVED | S-020 |
| B02 | Same sender, same connection, within 72 h | joined, same_sender | S-018 |
| B03 | Same sender after 72 h | new conversation | |
| B04 | Same sender at exactly 72 h | joined | |
| B05 | Same email on another connection, unverified | kept apart, candidate | S-019 |
| B06 | Verified email across channels | joined, verified_customer | S-018 |
| B07 | Address verified for another customer than the link | kept apart | |
| B08 | Address since reassigned, same connection | CONFLICTING_EVIDENCE | S-005 |
| B09 | Shared mailbox used by two linked customers | never merged | S-011 |
| B10 | Two active conversations of one verified customer | MANUAL_REVIEW_REQUIRED | S-008 |
| B11 | Two same-sender conversations | MANUAL_REVIEW_REQUIRED | S-004 |
| B12 | Spoofed email of a verified customer on the email channel | Gap: joins; channel authentication not assessed | |
| B13 | Spoofed SMS sender number of a verified phone | not auto-joined | |
| B14 | Spoofed caller id on voice | not auto-joined | |
| B15 | SMS gateway sends `verified: true` | stored unverified | |
| B16 | Social handle equal to a webhook external id | different connections, not joined | |
| B17 | Sender fields differing only in email case | same sender | |
| B18 | Look-alike unicode domain | not joined | |
| B19 | Empty-string sender id | treated as no sender | |
| B20 | Forged decision, evidence same_sender, unrelated sender | database refuses | S-022 |
| B21 | Forged verified_customer for an observed address | database refuses | S-022 |
| B22 | Forged handoff_code with no completed handoff | database refuses | S-022 |
| B23 | Forged chat_session for a non-chat message | database refuses | |
| B24 | Forged evidence "none" into a used conversation | database refuses | S-022 |
| B25 | System (no person) records human_confirmed | database refuses | |
| B26 | Person joins two customers' messages | refused | S-023 |
| B27 | Person joins two unlinked strangers | Gap: allowed, recorded as theirs | |
| B28 | Rewrite conversation's customer | refused | S-024 |
| B29 | Update or delete a decision | refused | S-024 |
| B30 | Delete a message placement | refused | S-024 |
| B31 | System moves a placed message | refused | |
| B32 | Separate a wrongly joined message | new conversation, CONTINUITY_REJECTED, both decisions kept | |
| B33 | Separate the only message | refused | |
| B34 | Identity linked after placement | no re-evaluation (documented limit) | |
| B35 | Quarantined message | never placed | |

## C. Handoff codes
Setup: a conversation, offered channel email, agent.

| ID | Steps | Expected | Auto |
|---|---|---|---|
| C01 | Redeem a valid code | message joins | S-025 |
| C02 | Redeem twice | second refused | S-025 |
| C03 | Two redemptions at once | one wins | S-031 |
| C04 | Wrong code | "cannot be used" | S-025 |
| C05 | Code with surrounding spaces | accepted | |
| C06 | Code with changed case | refused | |
| C07 | Message on another channel | refused | S-027 |
| C08 | Message received before the offer | refused | S-028 |
| C09 | Expired code | refused | S-029 |
| C10 | Cancelled code | refused | S-030 |
| C11 | Replaced by a newer offer | old refused | S-041 |
| C12 | Lifetime over 72 h or under 1 h | refused | S-030 |
| C13 | Search the table for the code | digest only | S-026 |
| C14 | Offer to a revoked connection | refused | |
| C15 | Redeem onto another customer's message | refused, code stays open | |
| C16 | Redeem a quarantined message | refused | |
| C17 | Member without support.work redeems | 403 | |
| C18 | Alter an offer's expiry by SQL as the app | permission denied | |
| C19 | Reopen a completed offer | refused | |
| C20 | Brute force codes through the route | 120 bits; no route-specific limit (gap) | |

## D. Takeover and handling
Setup: conversation with messages; agents X and Y; supervisor Z.

| ID | Steps | Expected | Auto |
|---|---|---|---|
| D01 | X and Y take at once | one holder | S-032 |
| D02 | Take with a stale epoch | 409 | S-032 |
| D03 | Y releases X's | 403 | S-033 |
| D04 | Z releases X's | released | |
| D05 | X takes on behalf of Y by SQL | refused | |
| D06 | System takes over | refused | |
| D07 | Agent run requested after takeover | refused | S-034 |
| D08 | Next agent step after takeover | refused | |
| D09 | Step already executing at takeover | Gap: completes | |
| D10 | Chat message arrives, agent run starts before placement | refused | |
| D11 | Y requests a reply while X holds | refused | S-043 |
| D12 | Reply queued by X before Y takes over | sends (approved earlier; document) | |
| D13 | Y writes in the chat X holds | refused | |
| D14 | Release, then agent run | allowed | |
| D15 | Takeover emits one event per change | handling_changed with epoch | |
| D16 | Holder loses support.work | cannot release; supervisor can | |
| D17 | Holder leaves the workspace | supervisor releases | |
| D18 | Rapid take and release, 100 times | epoch strictly increases | |

## E. Contact withdrawal
Setup: customer with replies possible on two channels.

| ID | Steps | Expected | Auto |
|---|---|---|---|
| E01 | Withdraw email, request email reply | refused | S-042 |
| E02 | Withdraw email, request SMS reply | allowed | |
| E03 | Withdraw any | every channel refused | |
| E04 | Withdraw email, then allow any | email still refused | S-036 |
| E05 | Withdraw, then allow same channel | allowed | |
| E06 | Withdraw after approval, before send | denied contact_withdrawn | S-044 |
| E07 | Withdraw between retries | unknown, not resent | |
| E08 | Withdraw while executing | that attempt completes | |
| E09 | Customer identified after the request, already withdrawn | stopped at send | |
| E10 | Reply naming an unknown message | refused | |
| E11 | Reply requested before this migration | not sent, contact_unverifiable | |
| E12 | Requester cannot see the case | refused, never unchecked | |
| E13 | Worker cannot see a restricted case | check still applies | |
| E14 | Chat write after webchat withdrawal | refused | |
| E15 | Unknown customer | not blockable (documented) | |
| E16 | Rewrite a preference | refused | S-035 |
| E17 | Preference without a source | refused | |
| E18 | Forged reply_contact row | can only cause refusal | |

## F. Sending and delivery reports
Setup: a sent reply; the gateway's connection secret.

| ID | Steps | Expected | Auto |
|---|---|---|---|
| F01 | Accepted, no report | PROVIDER_ACCEPTED | S-013 |
| F02 | Unknown outcome, no report | UNKNOWN | S-014 |
| F03 | Signed "delivered" | DELIVERED | |
| F04 | Signed "read" | READ | |
| F05 | "read" then "delivered" | stays READ | |
| F06 | "failed" after "delivered" | DELIVERED | |
| F07 | "failed" only | FAILED | |
| F08 | Report for a reply awaiting approval | ignored | |
| F09 | Report for a cancelled reply | ignored | |
| F10 | Report signed by another connection of the same workspace | not believed | |
| F11 | Bad signature | 401 | |
| F12 | Stale timestamp | 401 | |
| F13 | Replay of the same report | 200 duplicate, one row | |
| F14 | Unknown connection | 401, same as bad signature | |
| F15 | Revoked connection | 401 | |
| F16 | Webchat connection | 401 | |
| F17 | Unknown status word | 422 | |
| F18 | Malformed operation id | 422 | |
| F19 | Body over 1 KB | 413 | |
| F20 | GET | 405 | |
| F21 | Flood beyond the connection's limit | 429 | |
| F22 | Report for a non-existent operation | stored, no effect | |
| F23 | Report arrives before the send is recorded | shown once the state allows | |
| F24 | Update or delete a report | refused | |
| F25 | Forged report by someone holding the secret | Gap: believed; secret is the trust boundary | |

## G. Fallback
Setup: one case with messages on email and SMS; two replies awaiting approval.

| ID | Steps | Expected | Auto |
|---|---|---|---|
| G01 | Approve both, first pending | second not claimed | |
| G02 | First fails | second claimed | |
| G03 | First unknown | second stays held | |
| G04 | First accepted | held, expires unsent | |
| G05 | First reported failed | released | |
| G06 | Failed and delivered both reported | held | |
| G07 | First rejected by an approver | held | |
| G08 | First cancelled | held | |
| G09 | First denied at send | held | |
| G10 | Arrange after the second is approved | refused | |
| G11 | Same channel | refused | |
| G12 | Different cases | refused | |
| G13 | A reply as its own fallback | refused | |
| G14 | Chain of three | refused | |
| G15 | Two replies fallback for each other | refused | |
| G16 | System arranges | refused | |
| G17 | Member arranges | 403 | |
| G18 | Delete the link as the app | refused | |
| G19 | Second channel withdrawn before release | denied at send | |
| G20 | Approval lapses before the first fails | expired, never sent | |

## H. Web chat link and session
Setup: webchat connection; invited session.

| ID | Steps | Expected | Auto |
|---|---|---|---|
| H01 | Open the link | session secret returned | |
| H02 | Open again | 410 | |
| H03 | Two opens at once | one succeeds | |
| H04 | Wrong invite secret | 410 | |
| H05 | Expired link | 410 | |
| H06 | Link over 24 h | refused at creation | |
| H07 | Open an ended session | 410 | |
| H08 | Send with the invite secret after opening | 410 | |
| H09 | Send before opening | 410 | |
| H10 | Idle 30 minutes then send | 410 | |
| H11 | 8 hours though active | 410 | |
| H12 | Customer ends, then sends | 410 | |
| H13 | Agent ends while customer types | 410, message not stored | |
| H14 | Guess session ids | 410, indistinguishable from ended | |
| H15 | Malformed id or secret | 400 | |
| H16 | 21 messages in a minute | 429 | |
| H17 | 201st message | 410 | |
| H18 | Concurrent sends at the limit | count exact | |
| H19 | Resend with the same message id | stored once | |
| H20 | Same message id, different words | first kept, second ignored (gap: no conflict reply) | |
| H21 | Revoke the connection mid-session | sends fail, nothing stored | |
| H22 | Intake login inserts a session | refused | |
| H23 | Intake login extends expiry | permission denied | |
| H24 | Intake login changes the session secret | refused | |
| H25 | Intake login reopens an ended session | refused | |
| H26 | Agent without support.work invites | 403 | |
| H27 | Invite on a non-webchat connection | refused | |
| H28 | Staff sets a session open by SQL | refused | |
| H29 | Read stored secrets as the app | column not granted | |
| H30 | Forwarded unused link opened by a stranger | Gap: accepted | |
| H31 | Stranger with a forwarded link reads history | none shown | |
| H32 | Signed webhook post to a webchat connection | 401 | |
| H33 | Form post from another site | 415 | |
| H34 | Cross-origin script request | preflight unanswered | |
| H35 | 500 concurrent sessions behind one proxy address | Gap: shared rate limit | |

## I. Chat content and page
| ID | Steps | Expected | Auto |
|---|---|---|---|
| I01 | Message containing script tags | shown as text both sides | |
| I02 | Staff reply containing markup | shown as text | |
| I03 | NUL character | 400 | |
| I04 | 2,001 characters | 400 | |
| I05 | Whitespace only | 400 | |
| I06 | Body over 12 KB | 413 | |
| I07 | Address bar after opening | fragment removed | |
| I08 | Reload in the same tab | resumes | |
| I09 | Server logs after a session | no secret, no text | |
| I10 | Page in a frame | blocked by policy | |
| I11 | Page hidden when a reply arrives | not marked seen | |
| I12 | Claim a huge "seen" count | only fetched replies of that session | |
| I13 | Negative or text "after" | treated as 0 | |
| I14 | Prompt injection in a chat message | data only; triage rules apply | |
| I15 | Chat message identity resolution | no customer created | |

## J. Attachments
Setup: open session.

| ID | Steps | Expected | Auto |
|---|---|---|---|
| J01 | Send a PNG | stored pending | |
| J02 | Download while pending | refused | |
| J03 | No scanner configured | stays pending forever | |
| J04 | EICAR file with a scanner | rejected, never downloadable | |
| J05 | Scanner crashes or times out | stays pending | |
| J06 | Executable renamed .png | refused by content | |
| J07 | HTML or SVG as text | accepted only as text, downloaded not rendered | |
| J08 | File of 1 MB plus one byte | refused | |
| J09 | Empty file | refused | |
| J10 | Sixth file in a session | refused | |
| J11 | Two uploads at once at the limit | at most five | |
| J12 | Path traversal in the name | sanitised | |
| J13 | Name with CR LF or quotes | sanitised | |
| J14 | Invalid base64 | 400 | |
| J15 | Person marks a file clean | refused | |
| J16 | Change a verdict | refused | |
| J17 | Intake login reads file bytes | not granted | |
| J18 | Member downloads | 403 | |
| J19 | After 30 days | bytes removed, record kept | |
| J20 | PDF with active content | relies on the scanner (gap) | |
| J21 | Polyglot PNG/HTML | served as download only | |
| J22 | Download a clean file | needs customer.read; an access row is recorded | |

## K. SMS, voice and social intake
Setup: one connection of each kind.

| ID | Steps | Expected | Auto |
|---|---|---|---|
| K01 | Signed SMS | accepted, event v2 | |
| K02 | Signed voice transcript | accepted | |
| K03 | Signed social message | accepted | |
| K04 | Unsigned | 401 | |
| K05 | Replayed message id, same body | duplicate | |
| K06 | Replayed id, other body | 409 | |
| K07 | Wrong content type | 415 | |
| K08 | Non-JSON body | quarantined | |
| K09 | Array as body | quarantined | |
| K10 | Missing text | accepted, no readable words | |
| K11 | Oversized transcript | 413 | |
| K12 | Rate beyond the connection | 429 | |
| K13 | Channel named in the body differs from the connection | connection wins | |
| K14 | Tenant named in the body | ignored | |
| K15 | Old event consumer receives v2 | processed, not parked | |
| K16 | Email and webhook still publish v1 | unchanged | |
| K17 | Identity resolution for an SMS number | unverified claim only | |
| K18 | Support case opens from SMS | yes | |
| K19 | AI triage of a social message | same redaction and policy | |
| K20 | Provider-native signature (no gateway) | 401: not supported | |

## L. Translation
Setup: AI enabled, translate route approved, fake provider.

| ID | Steps | Expected | Auto |
|---|---|---|---|
| L01 | Translate a message | stored, shown with "machine translation" | |
| L02 | No route | denied no_route | |
| L03 | AI disabled | denied ai_disabled | |
| L04 | Budget exhausted | not sent | |
| L05 | Provider not allowed by policy | not sent | |
| L06 | Card number in the message | redacted before sending | |
| L07 | Injection text in the message | translated, not obeyed | |
| L08 | Model adds a link | rejected | |
| L09 | Bad language code from the model | rejected | |
| L10 | Bad target language in the request | 400 | |
| L11 | Translation is never sent to a customer by itself | no operation, no chat reply | |
| L12 | System requests a translation | refused | |
| L13 | Erase the message | translations and drafts removed | |
| L14 | Erase while the model runs | not stored | |
| L15 | Read or request a translation without customer.read | 403; each permitted one records a content access | |
| L16 | Repeated requests | new generation each, budget applies | |
| L17 | Draft over 4,000 characters | refused | |
| L18 | Draft translation after its message is erased | refused | |

## M. Events, evidence and data lifecycle
| ID | Steps | Expected | Auto |
|---|---|---|---|
| M01 | Every decision | one event and one evidence intake | S-040 |
| M02 | Rolled-back placement | no event, no evidence | |
| M03 | Event data | identifiers only | |
| M04 | Published v1 contract | unchanged | |
| M05 | Lock file against contracts | matches | |
| M06 | Erased content | context says incomplete | S-039 |
| M07 | Customer erasure | preference text remains (gap) | |
| M08 | Content hold on a chat message | not erased | |
| M09 | Retention of chat messages | follows the connection | |
| M10 | Staff chat words after 30 days | removed | |
| M11 | Evidence ledger chain verifies | intact | |
| M12 | Logs across a full journey | no content, address or secret | |
| M13 | Export of a customer | chat replies not included (gap) | |
| M14 | Conversation tables hold no message content | confirmed | |

## N. Failure, concurrency and operations
| ID | Steps | Expected | Auto |
|---|---|---|---|
| N01 | Worker killed mid-placement | nothing partial | |
| N02 | Two workers placing | one decision per message | |
| N03 | One message that always fails | others placed, failure logged | |
| N04 | 100 permanently failing messages | Gap: starve the pass | |
| N05 | Two messages of one new sender at once | one conversation | |
| N06 | Database down during chat send | 503, retry stores once | |
| N07 | Crash after commit before reply | resend stores once | |
| N08 | Out-of-order arrival | marked, not reordered silently | S-016 |
| N09 | Provider time far in the past | arrived_late | S-017 |
| N10 | Clock skew between nodes | database time used | |
| N11 | Migration on a database with data | applies | |
| N12 | Migrations applied in manifest order | success | |
| N13 | Rollback of application with new schema | old code runs | |
| N14 | Old worker with new events v2 | parked, visible in alerts | |
| N15 | Scanner missing binary | pending, logged | |
| N16 | Waiting-message alert | fires after 15 minutes | |
| N17 | Placement under load, one busy workspace | measured; no target set | |
| N18 | Second workspace unaffected by a failing first | processed | |
