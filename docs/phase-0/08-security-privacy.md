# Threat Model, Privacy Baseline and Security Controls

Deliverables 38–40. Status: **PROPOSED** design-time baseline. No code exists, so nothing has been assessed or tested. Phase 3 deepens this.

## 1. Threat model

**Assets:** tenant customer data; external write credentials; money (refunds, credits); policies and approvals; evidence ledger; knowledge; model budget.

**Trust boundaries:** B1 client → API; B2 external sender → intake; B3 tenant ↔ tenant; B4 application → model provider; B5 documents and messages → model context; B6 gateway → external system; B7 operator → production; B8 build → artifact.

**Threat actors:** malicious customer; malicious or compromised tenant user; outside attacker; compromised integration or dependency; insider operator; a model behaving unexpectedly.

| ID | Abuse case | Boundary | Treatment | Verify (phase) | Residual |
|----|-----------|----------|-----------|----------------|----------|
| T-01 | Forged or guessed tenant or object ID reads another tenant | B1, B3 | Server-derived tenant, RLS, object authorization | 5 | Low if tested |
| T-02 | Pooled connection or worker keeps the previous tenant | B3 | Per-transaction context, fail if unset | 5 | Low |
| T-03 | Customer message instructs the model to refund or disclose | B5 | No write tools; authority only in S7; output validation | 13 | Misleading text in drafts |
| T-04 | Poisoned knowledge document changes advice | B5 | Publication approval, provenance, content is data | 11 | Medium |
| T-05 | Forged or replayed webhook | B2 | Signature, timestamp, dedup | 8 | Low |
| T-06 | Customer impersonation to get a refund or address change | B2 | Sender address is not proof; verified identity for consequential actions | 9, 16 | Medium: needs a verification method per channel |
| T-07 | Repeated small refunds under the approval threshold | B1 | Cumulative limits per customer, order, agent, period | 16 | Medium |
| T-08 | Parameters changed after approval | B1 | Parameter hash bound to approval | 16 | Low |
| T-09 | Retry or replay duplicates a payment effect | B6 | Idempotency keys, unique constraints, reconcile-first | 18 | Depends on provider support |
| T-10 | Stolen connector credential | B6, B7 | Secret manager, gateway-only access, least scope, rotation | 18, 22 | Medium |
| T-11 | SSRF through connector or knowledge URL | B5, B6 | Egress allow-list, block internal ranges | 11, 22 | Low |
| T-12 | Operator or insider alters evidence | B7 | Insert-only role, hash chain, external checkpoints | 19 | Database superuser: needs external anchoring |
| T-13 | Malicious dependency or build tampering | B8 | Lockfiles, scanning, pinned actions, provenance | 4 | Medium |
| T-14 | Flood exhausts queues or model budget | B1, B2 | Rate limits, per-tenant quotas, bounded queues | 8, 12 | Low |
| T-15 | Personal data leaks through logs or prompts | B4 | Redaction, classification, log rules | 4, 12 | Medium |
| T-16 | Model provider retains or trains on tenant data | B4 | Contract terms, approved providers only | 12 | Depends on contract |
| T-17 | Stored script from a customer message runs in the agent workspace | B1 | Output encoding, content security policy | 21 | Low |
| T-18 | Social engineering of approvers with persuasive AI text | B5 | Show raw parameters and source facts, label AI text | 21 | Medium |
| T-19 | Webhooks missed or subscription removed, so state silently diverges | B2 | Poll for reconciliation, monitor subscriptions | 8, 22 | Delay until next poll |
| T-20 | Valid webhook replayed with another tenant's shop header, which the body signature does not cover | B2, B3 | Deduplicate; per-tenant endpoint; confirm the resource exists in that tenant's store | 8 | Low once confirmed |

**Review procedure:** update this table whenever a boundary, connector, tool or action type is added; a second reviewer challenges it at each program gate.

## 2. Privacy and data governance baseline

- **Roles (to be confirmed by counsel):** tenant as controller, Miles Platforms as processor of customer data.
- **Jurisdictions:** UNKNOWN (OD-09). Company documents include CAC filings by file name, which suggests Nigerian registration (INFERRED), so the Nigeria Data Protection Act is a candidate. Pilot tenants' customers may bring GDPR, UK GDPR or US state law. No compliance is claimed.

| Class | Examples | Rules |
|-------|----------|-------|
| Public | Product information | Integrity controls |
| Internal | Configuration, metrics | Authenticated |
| Confidential | Tenant policies, knowledge | Tenant-scoped |
| Personal | Names, contacts, orders, messages | Minimize, erasable, access audited, redacted from logs |
| Restricted | Credentials, keys, payment data, sensitive categories | Secret manager; card data is never stored |

**Principles:** purpose limitation; minimization; retention defined before collection; erasure that preserves evidence integrity (ADR-009); no real customer data in development or test; consent and lawful basis recorded for evaluation datasets.

## 3. Security control matrix

All controls: **NOT_IMPLEMENTED**.

| Control | Threats | Layer(s) | Phase |
|---------|---------|----------|-------|
| OIDC/SAML, MFA, session and token lifecycle | T-01 | identity | 6 |
| Deny-by-default authorization | T-01, T-07 | API, application | 6 |
| Row-level security | T-01, T-02 | database | 5 |
| Encryption in transit and at rest, KMS | T-10, T-15 | infrastructure | 4, 7 |
| Managed secrets and rotation | T-10 | infrastructure | 4, 18 |
| Input validation, output encoding, CSRF, CSP | T-17 | API, web | 6, 21 |
| Rate limits, quotas | T-14 | edge, application | 8 |
| Signature and replay checks | T-05 | intake | 8 |
| Tool and output containment | T-03, T-18 | ai modules | 13 |
| Knowledge publication control | T-04 | knowledge | 11 |
| Parameter-bound approvals, cumulative limits | T-06–T-08 | policy | 16 |
| Idempotency and reconciliation | T-09 | gateway | 18 |
| Append-only hash-chained ledger | T-12 | database | 19 |
| Egress restriction | T-11 | network | 11, 22 |
| Dependency, secret and code scanning; provenance | T-13 | CI | 4 |
| Log redaction and classification | T-15 | all | 4 |
| Provider governance | T-16 | gateway, contract | 12 |
