# Customer, Account, Conversation and Case: Definitions, States and Business Model

Status: PROPOSED by the AI engineering agent at the owner's request (2026-12-21); not approved, not independently reviewed. No table implements it.
Basis labels: APPROVED (already decided in this repository), PRACTICE (common engineering or market practice), PROPOSED (my judgement).

## 1. The two owner decisions already implemented (identity 005)

| Decision | Rule | Consequence to know |
|---|---|---|
| A tenant always keeps an administrator | The last active human `tenant_admin` cannot be revoked, suspended, stripped of the role or disabled. Checked at commit, so a replacement in the same transaction counts. Terminating tenants are exempt | To disable a compromised sole administrator: first revoke their sessions and unlink the external identity, appoint a replacement through the owner role, then disable |
| A disabled principal is never re-enabled | Refused for every role | **An external identity stays linked to its principal permanently, so a disabled person cannot sign in again with the same provider account.** A returning person needs a new provider subject. Use membership suspension, not disabling, for anything temporary |

## 2. Definitions

| Entity | Definition | Owner | Basis |
|---|---|---|---|
| Customer | A person or organisation the tenant serves. Never a user or principal of MilesResolve | BC-04 | APPROVED owner; PROPOSED wording |
| Identifier link | One way of recognising a customer (email, phone, commerce customer id), with its source and verification level | BC-04 | APPROVED (INV-013) |
| Account | The customer's account **in another system** (commerce, CRM). MilesResolve holds a reference and an observation, never the authoritative copy. One customer may have several | BC-12 reference, linked by BC-04 | APPROVED that profiles are external; PROPOSED definition |
| Conversation | An ordered thread with one customer on one channel | BC-03 | APPROVED owner |
| Message | One immutable item in a conversation; corrections are linked notes | BC-03 | APPROVED |
| Case | MilesResolve's commitment to resolve one customer problem. May span conversations; a conversation may raise several cases | BC-05 | APPROVED owner; PROPOSED cardinality |
| Ticket | The helpdesk's record of the same problem. Its status is stored separately and never sets case state | external | APPROVED (P1-DEC-04) |
| Verification | The record that an outcome was checked against evidence: `verified`, `failed` or `unknown` | BC-11 | APPROVED (INV-009) |

## 3. States

### Customer

`active` to `merged` (points to the survivor; reversible by unmerge) or `erased` (tombstone, final).
"Identity not established" is not a state of a customer: an interaction may simply have no customer yet (APPROVED, mission).
Merge only on a deterministic rule over verified identifiers, or an authorised human (APPROVED, INV-013). Prefer linking to merging, because unmerging is costly (PRACTICE).

Identifier link: `observed` to `verified` to `unlinked` (final). A model's match alone never creates a verified link.

### Conversation

`open` to `closed`. A new message within the tenant's window reopens it; after the window it starts a new conversation (PRACTICE).
Waiting and resolution belong to the case, not the conversation. Message delivery is its own field: `received`, or `queued`, `sent`, `delivered`, `failed`, `unknown`.

### Case

States are the approved list (P20-W01): `new`, `triaged`, `in_progress`, `waiting`, `resolved`, `closed`, `reopened`.

| From | To | Condition |
|---|---|---|
| new | triaged | priority set by declared rules; model signals are advice only |
| triaged | in_progress | assigned to a person or workflow |
| in_progress | waiting | `waiting_on` = customer, third_party, approval or system |
| waiting | in_progress | the awaited thing arrived, or the timer expired |
| in_progress, waiting | resolved | **every item of the case's resolution contract has a `verified` verification.** A generated reply or a provider acknowledgement is not enough (APPROVED, mission and INV-009) |
| resolved | reopened | customer returns or a verification is overturned; earlier evidence is kept |
| reopened | in_progress | |
| resolved | closed | by the system after a quiet window (PRACTICE: helpdesks close by timer, not by agent) |
| new, triaged, in_progress, waiting | closed | only with reason `duplicate`, `spam`, `withdrawn` or `abandoned` |

`closed` is final; later contact opens a new case linked to the old one (PRACTICE).
Every closed case carries a `close_reason`: `resolved_verified`, `duplicate`, `spam`, `withdrawn`, `abandoned`. Only the first counts as a resolution.
Enforcement when built: transition table and version column as for tenants, `resolved` set only by a function that reads verifications, rules in `06` section 1.

## 4. Business model

### What the market does

- Intercom prices its AI agent per outcome, at most once per conversation: [Intercom pricing](https://www.intercom.com/pricing) ($0.99 when read on 2026-12-21 through a search result).
- Zendesk bills AI agents per automated resolution, and states that only verified resolutions count: [Zendesk help center](https://support.zendesk.com/hc/en-us/articles/8357756668186-About-automated-resolutions-for-advanced-AI-agents).
- Definitions of "resolved" differ between vendors, and some count a customer who simply stops replying. Treat price comparisons with care.

### Proposal

**A platform subscription per tenant, plus a fee per verified resolution.**

- Billable unit: a case that reached `resolved` with all required verifications and was not reopened within the window. `unknown`, `failed`, `abandoned` and reopened cases are free.
- One charge per case resolution, keyed by tenant, case and resolution number, so retries cannot bill twice (the idempotency record provides the mechanism).
- Why it can stand out: the approved mission already requires verified outcomes and attributable evidence, so each invoice line can show its proof. Charging for silence is something this design can refuse to do.
- Why a subscription as well: outcome revenue alone swings with tenant volume and does not cover idle tenants.

### Not known, and needed before setting a price

Cost per case (model, integration and human time), expected volume per tenant, the share of cases that can be verified automatically, and what buyers will pay. There are no users yet. Measure these in a pilot; I have not proposed a price.
"Cost per verified resolution" is already a mission measure and should be tracked from the first pilot.

### Consequences for the architecture

Metering and entitlements belong to BC-01 (approved register). Usage is derived from case events, never typed in. A dispute must be answerable from stored evidence, which makes Phase 19 part of the revenue path, not only compliance.
