# Phase 26: adversarial scenarios

**None has been run.** 300 scenarios, ten in each of 30 areas. "Gap" means expected to fail or not covered by the build.

Unless a row says otherwise: preconditions are two workspaces A and B with a tenant administrator, a second
administrator, a member without privacy permissions, identified customers with messages, and an operator with a live second
factor. Evidence is the response and the rows of the tables concerned. Severity: H tenant, disclosure or irreversible loss;
M wrong or missing control; L other. Test implementation: **Auto** where `apps/test/governance.test.ts` covers it, otherwise
not written. Execution result: not run, for every row.

Columns: id | severity | threat or mechanism | expected result.

## 1. Tenant isolation (TI)
| TI01 | H | B reads A's registers | none |
| TI02 | H | B reads A's privacy requests and steps | none |
| TI03 | H | B approves A's register entry by id | nothing changes |
| TI04 | H | B releases A's hold by id | nothing changes |
| TI05 | H | B inserts a restriction naming A's customer | foreign key refuses |
| TI06 | H | B runs discovery on A's customer id | all zero |
| TI07 | H | B downloads A's access package by request id | refused |
| TI08 | H | Tenant id sent in a request body | ignored |
| TI09 | H | A's supplier approval used for B's AI call | refused for B |
| TI10 | H | A's workspace hold applied to B's erasure | B unaffected |

## 2. Data classification (DC)
| DC01 | M | New table without a class | test fails; treated as restricted (Auto) |
| DC02 | M | Table listed in two classes | test fails (Auto) |
| DC03 | M | Class for a table that does not exist | test fails (Auto) |
| DC04 | H | Lookup of unknown table | most restricted class (Auto) |
| DC05 | M | Column added holding personal data to a confidential table | Gap: classification is per table |
| DC06 | M | Personal data typed into a free-text reason | Gap: not detected |
| DC07 | M | Class downgraded in code | visible only in review of the change |
| DC08 | M | File store or log outside the database | listed as a store, not classified by record |
| DC09 | M | Class expected to drive access | Gap: access follows permissions, not class |
| DC10 | M | Tenant wants its own classes | Gap: not supported |

## 3. Purpose limitation (PL)
| PL01 | M | Purpose recorded without data categories | refused (Auto) |
| PL02 | M | Purpose approved by its author | refused |
| PL03 | H | AI call for a purpose never registered | Gap: purpose is not checked at call time |
| PL04 | M | Activity naming an unapproved purpose | Gap: reference not validated |
| PL05 | M | Purpose text edited after approval | refused; new version |
| PL06 | M | Retired purpose still referenced | Gap: no cascade |
| PL07 | M | Export used for another purpose than requested | Gap: not controlled after download |
| PL08 | H | Customer messages copied into an evaluation set | governed by evaluation permissions; Gap for purpose |
| PL09 | M | Analytics uses content | facts hold none |
| PL10 | M | Two versions in force at once | one approved version per key |

## 4. Consent (CO)
| CO01 | H | Consent edited | refused |
| CO02 | H | Consent deleted | refused |
| CO03 | M | Consent without wording version | refused |
| CO04 | M | Consent without evidence | refused |
| CO05 | H | Member records consent | refused |
| CO06 | H | System records consent | refused |
| CO07 | M | Withdrawal after consent | newest row holds; history kept |
| CO08 | M | Expired consent still shown as given | Gap: expiry is displayed, nothing enforces it |
| CO09 | H | Withdrawal expected to stop AI calls | Gap: a restriction must also be recorded |
| CO10 | M | Consent assumed from existing data | no consent row exists |

## 5. Data-subject rights (DS)
| DS01 | M | Unknown request kind | refused |
| DS02 | M | Request without a due date or its basis | refused |
| DS03 | H | Execute before approval | refused |
| DS04 | H | Approve own intake | refused |
| DS05 | H | Verifier approves | refused |
| DS06 | M | Close with a pending step | refused |
| DS07 | M | Close with a blocked step | refused |
| DS08 | M | Close with no steps | refused |
| DS09 | M | Reject without a reason | refused |
| DS10 | M | Reopen a closed request | refused |

## 6. Identity verification (IV)
| IV01 | H | Verify with no customer chosen | refused |
| IV02 | H | Verify with no account of the check | refused |
| IV03 | H | Change the customer after verification | refused |
| IV04 | H | Impostor using a shared e-mail address | person's judgement; verification text kept |
| IV05 | H | Representative without authority | person's judgement; requester recorded |
| IV06 | M | Same person verifies and takes in | allowed; a third person approves |
| IV07 | M | Verification note contains identity document numbers | Gap: not prevented |
| IV08 | H | Request for a customer of another workspace | foreign key refuses |
| IV09 | M | Merged customer | discovery, holds and restrictions include merged records; Gap: chains of merges followed one step |
| IV10 | H | Request taken from an unverified chat | stays in received until verified |

## 7. Data discovery (DD)
| DD01 | M | Messages of a merged identity | counted |
| DD02 | M | Messages never linked to a customer | Gap: not found |
| DD03 | M | Name inside another customer's message | Gap: not found |
| DD04 | M | Chat replies and attachments | listed as not included |
| DD05 | M | Model summaries of a conversation | Gap: only proposals and interpretations counted |
| DD06 | M | Evidence ledger entries | attested step |
| DD07 | M | Records in connected systems | attested step |
| DD08 | M | More than 500 items in a package | marked truncated |
| DD09 | H | Discovery by a reader without manage | refused |
| DD10 | M | Discovery shows content | counts only |

## 8. Erasure (ER)
| ER01 | H | Erase customer record without customer.erase | refused by Phase 9 |
| ER02 | H | Erase customer record before approval | refused |
| ER03 | H | Erase a held customer | refused |
| ER04 | H | Mark messages verified while bodies remain | refused |
| ER05 | M | Messages emptied by the sweep after customer erasure | then verifiable |
| ER06 | M | Mark backups verified | refused; attest only |
| ER07 | M | Attest without saying what was done | refused |
| ER08 | H | Erasure claimed complete with supplier pending | cannot close |
| ER09 | M | Cases keep subject text after erasure | Gap: step is attested, no function |
| ER10 | M | Analytics facts after erasure | hold no identifier; age out |

## 9. Retention (RT)
| RT01 | H | Register entry expected to delete data | it does not; periods are set where they were |
| RT02 | M | Policy without basis | refused (Auto) |
| RT03 | M | Period zero or huge | refused (Auto) |
| RT04 | M | Policy disagrees with the configured period | Gap: not compared |
| RT05 | H | Sweep removes a held message | skipped |
| RT06 | M | Many held rows starve the content sweep | excluded before the limit |
| RT07 | M | Many held derived rows starve a derived sweep | Gap: possible |
| RT08 | H | Audit purge under a workspace hold | none removed |
| RT09 | M | Customer retention under a customer hold | not due |
| RT10 | M | Records with no period | kept indefinitely |

## 10. Legal holds (LH)
| LH01 | H | Delete a hold | refused |
| LH02 | H | Release by the asker | refused |
| LH03 | H | Release without being asked | refused |
| LH04 | H | Release by direct update of released_at | same guard |
| LH05 | H | Change scope or subject | refused |
| LH06 | M | Workspace hold with a subject | refused |
| LH07 | H | Operator erases a held message | refused |
| LH08 | M | Hold placed while a sweep holds the row | Gap: sweep in flight may finish first |
| LH09 | M | Hold past review | shown; stays in force |
| LH10 | H | Hold expected to stop ledger redaction | Gap: ledger has its own holds |

## 11. Backup restoration (BR)
| BR01 | H | Restore brings back erased messages | replay empties them |
| BR02 | H | Services started before replay | Gap: script warns, does not block |
| BR03 | H | Journal kept only in the restored database | lost; must be kept outside |
| BR04 | M | Replay run twice | second is harmless or reported |
| BR05 | M | Replay of a message under hold | refused and listed |
| BR06 | H | Erased customer records return | listed for an administrator to erase again |
| BR07 | H | Holds placed after the backup | listed to place again |
| BR08 | H | Revoked access returns | Gap: manual check |
| BR09 | H | Withdrawals and restrictions recorded after the backup | Gap: not in the journal |
| BR10 | M | Journal altered before replay | Gap: not signed |

## 12. Data lineage (LN)
| LN01 | M | Proposal of an erased message | erased with it |
| LN02 | M | Interpretation of an erased message | erased with it |
| LN03 | M | Held message's proposal at content expiry | kept |
| LN04 | M | Translation of an erased message | erased with it |
| LN05 | M | Analytics row from a record | source id only |
| LN06 | M | Export file from a record | Gap: copies are not tracked |
| LN07 | M | Embeddings of knowledge | none personal by design; Gap if a document names a person |
| LN08 | M | Cached model answer | Phase 12 rules; Gap for discovery |
| LN09 | M | Events carrying payload | age by event retention; Gap for erasure |
| LN10 | M | Inventory lineage graph | Gap: not built |

## 13. AI disclosure (AI)
| AI01 | H | Enforcement on, no supplier | attempt refused provider_not_approved |
| AI02 | H | Supplier approved but past review | refused |
| AI03 | H | Supplier only submitted | refused |
| AI04 | H | Supplier suspended | refused |
| AI05 | H | Region outside the allowed list | refused |
| AI06 | H | Regions restricted, supplier states none | refused |
| AI07 | H | Restricted customer's message | processing_restricted |
| AI08 | M | Fallback to a second provider | checked again per attempt |
| AI09 | H | Call with no linked customer | restriction cannot apply; Gap |
| AI10 | H | Evaluation or embedding call outside ai_attempt | Gap: not covered |

## 14. AI-derived data (AD)
| AD01 | M | Summary after message erasure | Phase 12 erasure rules |
| AD02 | M | Proposal after ai_content period | emptied unless held |
| AD03 | H | Agent step text after customer erasure | Gap: no cascade |
| AD04 | M | Restriction recorded after a draft exists | draft remains; no new calls |
| AD05 | M | Draft made before restriction then sent | send restriction is separate |
| AD06 | M | Provider keeps prompts | recorded terms only |
| AD07 | M | Training use asserted without evidence | required field; truth not checked |
| AD08 | M | Data minimisation before sending | existing Phase 12 behaviour; no new redaction |
| AD09 | H | Prompt injection asks the model to ignore restriction | enforced outside the model |
| AD10 | H | Model output used as a legal decision | no code does |

## 15. Supplier governance (SG)
| SG01 | M | Supplier without agreement field | refused (Auto) |
| SG02 | H | Author approves | refused |
| SG03 | H | Edit providers after approval | refused |
| SG04 | M | New version drafted | old stays in force until approval |
| SG05 | M | New version approved | old retired |
| SG06 | H | Connector activated without cover, enforcement on | refused |
| SG07 | M | Active connector when enforcement turns on | stays; preview lists it |
| SG08 | H | Supplier retired, connector still active | Gap: not suspended |
| SG09 | M | Offboarding deletion claimed | attested only |
| SG10 | M | Certification claimed by supplier | Gap: no verification |

## 16. Subprocessor changes (SP)
| SP01 | M | New subprocessor | recorded as a supplier version by a person |
| SP02 | M | Provider adds a region silently | Gap: not detected |
| SP03 | M | Provider changes training terms | Gap: not detected |
| SP04 | M | Review date passes | approval stops counting; finding |
| SP05 | M | Custom connector pointing elsewhere | covered by connector name only |
| SP06 | H | Outbound action endpoint to an unapproved party | Gap: endpoints not checked |
| SP07 | H | E-mail or message gateway unapproved | Gap: not checked |
| SP08 | M | Identity provider not recorded | Gap: manual |
| SP09 | M | Two entries for one legal entity | allowed |
| SP10 | M | Change notice period | Gap: none |

## 17. Cross-border transfers (XB)
| XB01 | M | Transfer without mechanism | refused (Auto) |
| XB02 | H | Transfer entry expected to block traffic | it does not |
| XB03 | H | AI call to a region not listed | refused when regions restricted |
| XB04 | M | Region names spelled differently | treated as different: refused |
| XB05 | H | Provider endpoint processes elsewhere than recorded | Gap: declared, not verified |
| XB06 | M | Backups abroad | Gap: not checked |
| XB07 | M | Support access from abroad | Gap: not checked |
| XB08 | M | Export downloaded abroad | Gap: not checked |
| XB09 | M | Residency claimed from this setting alone | screen makes no such claim |
| XB10 | M | Empty allowed list | no restriction |

## 18. Access governance (AG)
| AG01 | H | Member opens governance | refused |
| AG02 | H | System token on governance routes | refused |
| AG03 | M | Review snapshot taken | every active assignment |
| AG04 | H | Decide own access | refused |
| AG05 | M | Change a decision | refused |
| AG06 | M | Revoke decided but not carried out | stays a finding |
| AG07 | M | Access granted after snapshot | next review |
| AG08 | H | Review used to revoke directly | cannot; access screens do |
| AG09 | M | Service credentials in review | Gap: not included |
| AG10 | M | Delegations in review | Gap: not included |

## 19. Privileged access (PA)
| PA01 | H | Approval actions without step-up | step-up required |
| PA02 | H | Operator reads tenant content through governance | no such function |
| PA03 | H | Journal without second factor | refused |
| PA04 | M | Journal contents | identifiers and times only |
| PA05 | H | Database superuser edits history | Gap: not prevented |
| PA06 | M | Operator places a governance hold | not possible; tenant's people do |
| PA07 | M | Emergency access | Phase 6 mechanisms; not in reviews |
| PA08 | H | Last approver leaves | Gap: second-person steps stall |
| PA09 | M | Administrator grants second account to self | review shows both; Gap: not detected |
| PA10 | M | Role permissions widened by migration | parity test |

## 20. Encryption (EN)
| EN01 | H | Database volume unencrypted | Gap: not checked |
| EN02 | H | Backup files unencrypted | security-check on the file fails |
| EN03 | H | Plain connection to database | remote fails; private network warns |
| EN04 | H | Provider call over http | refused by transport |
| EN05 | M | Key rotation overdue | Gap: not monitored |
| EN06 | M | Control claims encryption with no evidence | appears as control without evidence |
| EN07 | M | Downloaded package unencrypted | Gap: plain JSON |
| EN08 | M | Journal file unencrypted | holds identifiers only |
| EN09 | M | Custom cryptography added | none in this phase |
| EN10 | L | Evidence digest collision | SHA-256 recorded as text only |

## 21. Secrets (SE)
| SE01 | H | Secret typed into supplier entry | common shapes refused (Auto for the detector); Gap for others |
| SE02 | H | Secret in incident note | refused on the same terms |
| SE03 | M | Secret in evidence source | refused on the same terms |
| SE04 | H | Governance logs note text | none logged |
| SE05 | M | Gauge labels carry tenant data | finding names only |
| SE06 | H | Operator session secret in journal | not written |
| SE07 | M | Secret in source control | outside this phase |
| SE08 | H | Access package includes credentials | customer data only |
| SE09 | M | Evidence package includes secrets typed into records | as recorded |
| SE10 | M | Error reveals table internals | console's standard errors |

## 22. Incident response (IR)
| IR01 | M | Incident created already closed | starts detected |
| IR02 | H | Delete an incident | refused |
| IR03 | H | Edit an entry | refused |
| IR04 | M | Correction | new entry naming the old |
| IR05 | M | Change discovery time | refused |
| IR06 | H | Close without assessment | refused |
| IR07 | M | Change after closing | refused |
| IR08 | M | Skip from detected to recovered | allowed; Gap: order not enforced |
| IR09 | M | No notification date set | no deadline shown; none assumed |
| IR10 | M | Alert raises incidents by itself | none does |

## 23. Breach assessment (BA)
| BA01 | H | Confirm breach with no assessment, when recording the incident or later | refused |
| BA02 | H | Downgrade a confirmed breach without approval | refused |
| BA03 | H | Proposer approves notification | refused |
| BA04 | M | Decide with nothing proposed | refused |
| BA05 | M | Suspected fact shown as confirmed | confirmed only when marked |
| BA06 | M | Affected count invented | free text; Gap: no evidence link |
| BA07 | H | Notification sent automatically | nothing sends |
| BA08 | M | Deadline passes | finding and alert |
| BA09 | M | Several jurisdictions with different dates | Gap: one date |
| BA10 | M | AI classifies the incident | no code does |

## 24. Regulatory evidence (RE)
| RE01 | M | Obligation without source | refused (Auto) |
| RE02 | M | Obligation without legal validation state | refused (Auto) |
| RE03 | H | Screen shows compliant | no such status |
| RE04 | M | Package contains drafts | approved only |
| RE05 | H | Package without export permission | refused |
| RE06 | M | Evidence for a control not approved | refused |
| RE07 | H | Collector reviews own evidence | refused |
| RE08 | H | Evidence edited after review | refused |
| RE09 | M | Failed result hidden by a later pass | latest wins; both kept |
| RE10 | M | Artifact behind a digest is lost | Gap: not stored here |

## 25. Control mapping (CM)
| CM01 | M | Obligation naming a missing control | Gap: not validated |
| CM02 | M | Control without test method | refused (Auto) |
| CM03 | M | Approved control with no evidence in a year | finding |
| CM04 | M | Retired control's evidence | kept |
| CM05 | M | Same key in two registers | independent |
| CM06 | M | Control claimed operating because code exists | only evidence counts |
| CM07 | M | Frequency shorter than a year missed | Gap: one year for all |
| CM08 | M | Framework wrongly marked applicable | person's judgement, approved by another |
| CM09 | M | Obligation changes in law | Gap: no feed; review date |
| CM10 | M | Evidence gathered automatically | Gap: entered by people |

## 26. Governance configuration (GC)
| GC01 | H | Enforcement turned off by manage only | refused |
| GC02 | M | Setting deleted | refused |
| GC03 | M | Previous values of setting | Gap: only latest kept |
| GC04 | H | One person turns enforcement off | allowed with step-up; Gap: no second approver |
| GC05 | M | Preview changes data | reads only |
| GC06 | M | Preview misses connectors not active | stated scope |
| GC07 | H | Tenant setting weakens a platform control | can only add restrictions |
| GC08 | M | Configuration versions of Phase 23 | not used; Gap |
| GC09 | M | Effective date in the future | Gap: immediate |
| GC10 | M | Two administrators save at once | last wins |

## 27. Audit integrity (AU)
| AU01 | H | Edit consent, restriction or entry | refused |
| AU02 | H | Change approver on a record | refused |
| AU03 | H | Forge collected_by | overwritten |
| AU04 | H | Forge placed_by | overwritten |
| AU05 | H | Backdate placed_at | overwritten |
| AU06 | M | Step history | Gap: only latest status kept |
| AU07 | M | Who read a privacy request | Gap: not logged |
| AU08 | M | Who downloaded a package | recorded and sealed into the ledger |
| AU09 | M | Governance actions in the evidence ledger | each write captured; free text as a digest |
| AU10 | M | Truncate a history table | Gap: no truncate trigger; no grant to app |

## 28. Lifecycle workers (LW)
| LW01 | M | Content sweep under hold | skips held |
| LW02 | M | Derived sweep under hold | row left unchanged |
| LW03 | M | Sweep repeats on held rows | ends when nothing changes |
| LW04 | M | Worker killed mid-batch | transaction rolls back |
| LW05 | M | Two workers sweep | locked rows skipped |
| LW06 | H | Sweep across tenants | each row checked against its own tenant's holds |
| LW07 | M | Orchestrated deletion across systems | Gap: none; steps are done by people |
| LW08 | M | Request retried | steps not duplicated |
| LW09 | M | Stale request instruction executed later | no instructions are queued |
| LW10 | M | Stats query on large tables | Gap: unmeasured |

## 29. External deletion (XD)
| XD01 | H | Supplier deletion assumed | attest only |
| XD02 | M | Request unfinished at the other system | closing refused |
| XD03 | M | Erasure request sent without a second person | gateway approval required |
| XD04 | M | Timeout treated as success | outcome unknown; closing refused |
| XD05 | M | Forged supplier confirmation | person's judgement |
| XD06 | M | Webhook confirmation | Gap: none |
| XD07 | M | Supplier refuses | mark blocked; request stays partial |
| XD08 | M | Connected system record retained | external_record not erased; Gap |
| XD09 | M | Gateway keeps delivery logs | recorded terms |
| XD10 | M | Same deletion attested twice | latest kept |

## 30. Recovery and reconciliation (RC)
| RC01 | M | Migration onto a database with data | applies; nothing removed |
| RC02 | H | Migration leaves enforcement on | off by default |
| RC03 | M | Code deployed before migration | governance routes fail only |
| RC04 | M | Old code after migration | triggers still enforce |
| RC05 | H | Replaced purge function differs from the original beyond holds | review and test required |
| RC06 | H | Renamed expiry function breaks customer retention | test required |
| RC07 | M | Rollback of triggers | documented |
| RC08 | M | Disclosure guard errors | AI task fails closed |
| RC09 | M | Hold table unreadable to a sweep role | sweep errors rather than erases |
| RC10 | M | Counts after replay compared with journal | replay prints totals and failures |
