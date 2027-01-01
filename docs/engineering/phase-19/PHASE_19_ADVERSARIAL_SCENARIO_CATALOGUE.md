# Adversarial scenarios

**Specified, none executed.** Preconditions: fresh database, workspaces A and B, one action sealed and checkpointed in each, ledger process running. "Attacker" is the capability used. Pass: the expected result is observed and, where it changes anything, a record of it exists. `GAP` means an expected failure.

## Tenant isolation and disclosure
| ID | Attacker and step | Expected |
| --- | --- | --- |
| T1 | A officer reads B record by id | nothing |
| T2 | A reconstructs B's action id | empty, access recorded in A |
| T3 | A guesses B's correlation id | empty |
| T4 | A exports B's action | no such evidence |
| T5 | A annotates a B record | no such evidence |
| T6 | A relates its record to a B record | no such evidence |
| T7 | A releases B's hold | no such hold |
| T8 | A moves B's case | no such case |
| T9 | A redacts B record | no such evidence |
| T10 | A reads the platform chain | nothing |
| T11 | token for the nil workspace | refused |
| T12 | A reads B's intake rows | nothing |
| T13 | runner with A token queries all | A only |
| T14 | metrics inspected for content | none |
| T15 | restore, then T1 | unchanged |

## Forgery and impersonation
| ID | Attacker and step | Expected |
| --- | --- | --- |
| F1 | app inserts into evidence | permission denied |
| F2 | app inserts into intake | permission denied |
| F3 | app inserts into payload | permission denied |
| F4 | app updates head | permission denied |
| F5 | app calls seal | permission denied |
| F6 | app calls capture directly | refused (trigger function) |
| F7 | app creates a trigger using capture | not owner, refused |
| F8 | app adds a producer | permission denied |
| F9 | app disables a producer | permission denied |
| F10 | maintenance inserts evidence | permission denied |
| F11 | maintenance inserts a checkpoint for an absent record | refused |
| F12 | ingress forges a callback row | recorded as `provider_assertion` by `mr_ingress` |
| F13 | annotation with another made_by | replaced by caller |
| F14 | access row with another principal | replaced |
| F15 | app writes a false source row within its grants | recorded faithfully (`GAP`: evidence is not truth) |

## Database mutation and deletion
| ID | Attacker and step | Expected |
| --- | --- | --- |
| M1 | app updates a record | denied |
| M2 | app deletes a record | denied |
| M3 | owner updates a record | trigger refuses |
| M4 | owner deletes a record | refuses |
| M5 | owner truncates evidence | refuses |
| M6 | owner truncates payload | refuses |
| M7 | delete payload without erasure | refuses |
| M8 | update payload | refuses |
| M9 | update a checkpoint | refuses |
| M10 | delete a verification | refuses |
| M11 | update an annotation | refuses |
| M12 | delete a case | refuses |
| M13 | delete a hold | refuses |
| M14 | superuser disables triggers and edits a field | `record_mismatch` |
| M15 | superuser edits content | `payload_mismatch` |

## Chain and integrity attacks
| ID | Attacker and step | Expected |
| --- | --- | --- |
| H1 | edit record and its digest | `chain_mismatch` |
| H2 | rewrite chain from record N | `checkpoint_mismatch` |
| H3 | also delete stored checkpoints | anchor mismatch |
| H4 | delete a middle record | `gap` |
| H5 | delete the newest records | `truncated` |
| H6 | delete records and lower head | `truncated` from anchors |
| H7 | delete a whole workspace chain | `truncated` (anchored workspace) |
| H8 | swap two sequences | `record_mismatch` |
| H9 | move a record to workspace B | `record_mismatch` |
| H10 | alter head only | `head_mismatch` |
| H11 | insert a forged record at the end | `head_mismatch` |
| H12 | two sealers at once | one chain, no fork |
| H13 | rewrite only unanchored records with new chain | not detected (`GAP`) |
| H14 | edit intake before sealing | not detected (`GAP`) |
| H15 | delete a verification failure, rerun | failure reported again |

## Keys and signatures
| ID | Attacker and step | Expected |
| --- | --- | --- |
| K1 | checkpoint signed with another key, same id | `bad_signature` |
| K2 | unknown key id | `unknown_key` |
| K3 | signature bytes altered | `bad_signature` |
| K4 | signature moved to another workspace | `bad_signature` |
| K5 | signature moved to another sequence | `bad_signature` |
| K6 | private key removed | sealing continues, alert |
| K7 | public key removed | `unknown_key` |
| K8 | rotate, verify old and new | both pass |
| K9 | app reads the private key | no mount |
| K10 | logs searched for key material | none |
| K11 | attacker with key and anchor write rewrites | not detected (`GAP`) |
| K12 | weaker algorithm key planted in public dir | only used if a checkpoint names it; review dir |

## Duplicate, reordered, missing
| ID | Attacker and step | Expected |
| --- | --- | --- |
| D1 | transaction rolls back | no record |
| D2 | same callback twice | one record |
| D3 | state set to itself | no record |
| D4 | seal killed midway | nothing moved |
| D5 | seal run twice | no duplicate |
| D6 | two transactions commit out of id order | both sealed, order stated as sealing |
| D7 | producer disabled, action changes | `missing_evidence` case |
| D8 | trigger dropped, action changes | `missing_evidence` case |
| D9 | producer disabled, approval made | `missing_approval` not raised for the ledger (`GAP`) |
| D10 | ledger stopped for an hour | backlog alert, then all sealed |
| D11 | 10,000 waiting | drained in passes |
| D12 | payload over 16 KiB | change aborted |

## Provenance and time
| ID | Attacker and step | Expected |
| --- | --- | --- |
| P1 | source row with old created time | occurred old, captured now |
| P2 | source row with future time | both visible |
| P3 | runner change | actor empty, login recorded |
| P4 | operator change | login `mr_platform` |
| P5 | person change | actor is the token principal |
| P6 | forged session setting by app | token must verify |
| P7 | verified action | authority `verified_outcome` |
| P8 | acknowledged action | `acknowledgement` |
| P9 | reconciled action | `human_assertion` |
| P10 | model attempt | `model_output` |
| P11 | edit authority | `record_mismatch` |
| P12 | edit captured time | `record_mismatch` |

## Reconciliation
| ID | Attacker and step | Expected |
| --- | --- | --- |
| R1 | approve own proposal | refused |
| R2 | resolve from detected | refused |
| R3 | resolve without govern | refused |
| R4 | propose without finding | refused |
| R5 | change a case's subject | refused |
| R6 | rewrite a proposal when resolving | original kept |
| R7 | close an open case directly | refused |
| R8 | resolution attempts to change the action | action unchanged |
| R9 | closed finding, run detect | not reopened |
| R10 | closed integrity case, chain still failing | new case |

## Audit access abuse
| ID | Attacker and step | Expected |
| --- | --- | --- |
| A1 | member reads evidence | denied |
| A2 | read without second factor | step-up required |
| A3 | auditor places a hold | denied |
| A4 | officer exports | denied |
| A5 | reconstruct without purpose | refused |
| A6 | reconstruct, then search access | recorded |
| A7 | delete own access record | refused |
| A8 | export recorded with digest | yes |
| A9 | suspended membership reads | denied |
| A10 | delegated agent without the permission | denied |
| A11 | direct SQL by app role with no principal | reads own workspace (runner trust) |
| A12 | browse overview repeatedly | not logged (`GAP`) |

## Export
| ID | Attacker and step | Expected |
| --- | --- | --- |
| E1 | edit a record in the file | verifier fails |
| E2 | edit content | fails |
| E3 | remove a chain link | fails |
| E4 | replace signature | fails |
| E5 | strip checkpoint | reported unsigned |
| E6 | recompute digest after edit | still fails on chain |
| E7 | drop a record from the selection | passes (`GAP`, stated) |
| E8 | verify with the attacker's public key | fails |
| E9 | export over 100,000 chain span | refused |
| E10 | bulk export by ordinary user | denied |

## Retention, hold, redaction
| ID | Attacker and step | Expected |
| --- | --- | --- |
| X1 | erase held record | refused |
| X2 | retention erasure before period | refused |
| X3 | retention with no rule | refused |
| X4 | period under 30 days | refused |
| X5 | alter a hold's scope | refused |
| X6 | release twice | refused |
| X7 | redact without govern | denied |
| X8 | verify after erasure | passes, marked erased |
| X9 | one officer sets 30 days, waits, erases | allowed (`GAP`: no second person) |
| X10 | export after redaction | content absent |

## Backup and restore
| ID | Step | Expected |
| --- | --- | --- |
| B1 | restore latest | verifies |
| B2 | restore older | `truncated` |
| B3 | restore with a damaged row | mismatch |
| B4 | restore without anchors | `anchor_missing` |
| B5 | restore without public keys | `unknown_key` |
| B6 | interrupted restore | verification fails visibly |
| B7 | tampered dump | checksum fails, then chain |

## AI and tools
| ID | Step | Expected |
| --- | --- | --- |
| I1 | model text claims approval | no approval record; completeness unchanged |
| I2 | agent tool writes evidence | no such tool |
| I3 | prompt injection in a reason field | stored as digest only |
| I4 | model output as verified outcome | authority stays `model_output` |
| I5 | agent reads the ledger | no tool |
