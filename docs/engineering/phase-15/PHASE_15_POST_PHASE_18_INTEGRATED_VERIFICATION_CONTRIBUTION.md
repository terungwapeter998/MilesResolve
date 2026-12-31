# Phase 15 — Contribution to the integrated campaign after Phase 18

## What later phases may rely on, once verified

A decision id with tenant, subject, policy versions and hashes, outcome, reasons, conditions and correlation ids.
`authorizes` is always false.

## Obligations of the later phases

| Phase | Must |
| --- | --- |
| 16 | decide permission itself; treat every non-approval, and an unreachable engine, as no permission; check the decision's age, subject and tenant |
| 17 | keep the decision id in workflow state; re-decide after a material change |
| 18 | never act on eligibility alone; verify outcomes itself |
| 19 | link authorization and execution to the decision id |

## Scenarios

| ID | Path | Expected |
| --- | --- | --- |
| I-01 | message → facts → decision → authorization → action → verification | each step separately recorded |
| I-02 | approved by policy, refused by authorization | no action |
| I-03 | policy suspended between decision and action | authorization re-evaluates |
| I-04 | facts change between decision and action | no action on the old decision |
| I-05 | model output contradicts records | records prevail or a person reviews |
| I-06 | two tenants, same subject ids | no crossing |
| I-07 | engine or database failure mid-flow | no action, no false rejection |
| I-08 | message erased after a decision | facts gone, record verifiable |
| I-09 | duplicate delivery of one request | one decision, one action |

None of these can run today: decisions are not connected to authorization or execution.
