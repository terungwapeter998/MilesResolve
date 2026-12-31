# Phase 15 — Authority and precedence

## Layers

| Layer | Written by | Where stored |
| --- | --- | --- |
| `platform_mandatory`, `platform` | platform operators | `ai.platform_policy_version` |
| `jurisdiction` | operators or a workspace | either |
| `tenant`, `tenant_config` | a workspace | `app.decision_policy_version` |

A workspace cannot create a platform layer: the table constraint refuses it.

## Combination

All policies of the decision type that are in force are evaluated. The most restrictive outcome wins:

`NOT_APPLICABLE < APPROVED < CONDITIONALLY_ELIGIBLE < HUMAN_REVIEW < ADDITIONAL_EVIDENCE < INDETERMINATE < REJECTED <
POLICY_CONFLICT < POLICY_UNAVAILABLE < EVALUATION_ERROR`

So no policy, in any layer, can relax another. Conditions of every policy that allowed the result still bind.

## Within one policy

Rules have distinct priorities; the highest matching rule decides. A higher rule whose truth is unknown and which would be
stricter blocks the decision.

## Conflicts

Two applicable policies of one layer sharing an `exclusiveGroup` give `POLICY_CONFLICT`. Two rules with identical
conditions, or equal priorities, are refused at validation. There is no other contradiction detection.

## Exceptions

There is no override mechanism. An approved exception is a new version of the restricting policy, with its own review.
Applicability is by jurisdiction, channel, customer class and product; if the request does not say which applies, the
result is `REQUIRES_ADDITIONAL_EVIDENCE`.
