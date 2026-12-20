# External System Responsibility Model

| Field | Value |
|---|---|
| Document ID | P1-D12 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | MRS-INT-002, MRS-INT-010 |
| Related decisions | None |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 12; directive §6.2. **Candidates only; no integration is approved or connected.**

### Customer

- **Business ownership:** Own requests
- **Data ownership:** Own statements
- **Authentication relationship:** Channel verification
- **Authorization relationship:** None over the platform
- **Trust level:** Untrusted
- **Information exchanged:** Messages, attachments, replies
- **Failure responsibility:** Customer responsible for truth of claims
- **Availability dependency:** Not required
- **Security exposure:** Abuse, impersonation
- **Contract boundary:** Channel contract
- **Authoritative for:** Only for what they said

### Customer support agent

- **Business ownership:** Tenant employer
- **Data ownership:** Own notes and decisions
- **Authentication relationship:** Tenant SSO
- **Authorization relationship:** Role permissions
- **Trust level:** Authenticated
- **Information exchanged:** Cases, approvals
- **Failure responsibility:** Tenant
- **Availability dependency:** Work queues
- **Security exposure:** Account takeover
- **Contract boundary:** Workspace API
- **Authoritative for:** Their own decisions

### Supervisor

- **Business ownership:** Tenant employer
- **Data ownership:** Approvals
- **Authentication relationship:** SSO with MFA
- **Authorization relationship:** Supervisor role
- **Trust level:** Privileged
- **Information exchanged:** Approvals, stops
- **Failure responsibility:** Tenant
- **Availability dependency:** Approvals wait
- **Security exposure:** Coercion, takeover
- **Contract boundary:** Workspace API
- **Authoritative for:** Approval facts

### Tenant administrator

- **Business ownership:** Tenant
- **Data ownership:** Configuration choices
- **Authentication relationship:** SSO with MFA
- **Authorization relationship:** Admin role
- **Trust level:** Privileged in tenant
- **Information exchanged:** Settings, users
- **Failure responsibility:** Tenant
- **Availability dependency:** Setup only
- **Security exposure:** Misconfiguration
- **Contract boundary:** Admin API
- **Authoritative for:** Tenant configuration

### Platform operator

- **Business ownership:** Miles Platforms
- **Data ownership:** Operational records
- **Authentication relationship:** Staff identity, MFA
- **Authorization relationship:** Operator role
- **Trust level:** Restricted
- **Information exchanged:** Telemetry, operations
- **Failure responsibility:** Miles Platforms
- **Availability dependency:** Incident response
- **Security exposure:** Insider
- **Contract boundary:** Operations tooling
- **Authoritative for:** Platform operations

### Enterprise owner (tenant owner)

- **Business ownership:** Tenant business
- **Data ownership:** Tenant risk settings
- **Authentication relationship:** SSO with MFA
- **Authorization relationship:** Owner role
- **Trust level:** Privileged in tenant
- **Information exchanged:** Policy acceptance
- **Failure responsibility:** Tenant
- **Availability dependency:** None at runtime
- **Security exposure:** Takeover
- **Contract boundary:** Admin API
- **Authoritative for:** Tenant authority delegation

### Commerce platform (Shopify candidate)

- **Business ownership:** Tenant's vendor
- **Data ownership:** Orders, products, refunds
- **Authentication relationship:** App credential per store
- **Authorization relationship:** Granted scopes
- **Trust level:** Trusted for own facts once verified
- **Information exchanged:** Orders, fulfillment, refunds
- **Failure responsibility:** Vendor and us by contract
- **Availability dependency:** High
- **Security exposure:** Stolen token, forged webhook
- **Contract boundary:** Versioned API and webhooks
- **Authoritative for:** Yes: orders and refunds

### Support platform (Zendesk or Gorgias candidate)

- **Business ownership:** Tenant's vendor
- **Data ownership:** Ticket thread
- **Authentication relationship:** OAuth or token
- **Authorization relationship:** Granted scopes
- **Trust level:** Same
- **Information exchanged:** Tickets, comments
- **Failure responsibility:** Vendor
- **Availability dependency:** High if used as channel
- **Security exposure:** Token theft, injected content
- **Contract boundary:** Versioned API
- **Authoritative for:** Yes: its ticket thread

### Email provider

- **Business ownership:** Vendor
- **Data ownership:** Delivery status
- **Authentication relationship:** API key, domain records
- **Authorization relationship:** Send and receive
- **Trust level:** Content untrusted
- **Information exchanged:** Messages, delivery events
- **Failure responsibility:** Vendor
- **Availability dependency:** High
- **Security exposure:** Spoofing
- **Contract boundary:** API, DKIM and SPF
- **Authoritative for:** Delivery status only

### Fulfillment provider

- **Business ownership:** Carrier or 3PL
- **Data ownership:** Shipment events
- **Authentication relationship:** API credential
- **Authorization relationship:** Read
- **Trust level:** Claims, may be stale or wrong
- **Information exchanged:** Tracking
- **Failure responsibility:** Provider
- **Availability dependency:** Medium
- **Security exposure:** Wrong status
- **Contract boundary:** API
- **Authoritative for:** Yes for carrier events, not for receipt by customer

### Payment provider

- **Business ownership:** Payment company
- **Data ownership:** Transactions
- **Authentication relationship:** Credential per tenant
- **Authorization relationship:** Read; write only if approved
- **Trust level:** Trusted for own ledger
- **Information exchanged:** Payment and refund status
- **Failure responsibility:** Provider
- **Availability dependency:** High for refunds
- **Security exposure:** Highest-value credential
- **Contract boundary:** API
- **Authoritative for:** Yes: money movement

### Subscription platform

- **Business ownership:** Vendor
- **Data ownership:** Subscriptions
- **Authentication relationship:** Credential per tenant
- **Authorization relationship:** Read; write only if approved
- **Trust level:** Same
- **Information exchanged:** Plans, renewals
- **Failure responsibility:** Vendor
- **Availability dependency:** Medium
- **Security exposure:** Unwanted change
- **Contract boundary:** API
- **Authoritative for:** Yes: subscription state

### Enterprise knowledge source

- **Business ownership:** Tenant
- **Data ownership:** Documents
- **Authentication relationship:** Connector credential
- **Authorization relationship:** Read
- **Trust level:** Content untrusted even if owned
- **Information exchanged:** Documents
- **Failure responsibility:** Tenant for accuracy
- **Availability dependency:** Medium
- **Security exposure:** Poisoning
- **Contract boundary:** Ingestion contract
- **Authoritative for:** Authoritative for the document, not for permission

### AI model provider

- **Business ownership:** Vendor
- **Data ownership:** None of ours
- **Authentication relationship:** Platform credential
- **Authorization relationship:** None
- **Trust level:** Output untrusted
- **Information exchanged:** Prompts, outputs
- **Failure responsibility:** Vendor for service
- **Availability dependency:** Medium: humans can continue
- **Security exposure:** Data retention, leakage
- **Contract boundary:** Gateway contract
- **Authoritative for:** No

### Identity provider

- **Business ownership:** Tenant or vendor
- **Data ownership:** User identities
- **Authentication relationship:** Federation trust
- **Authorization relationship:** Asserts identity, not our permissions
- **Trust level:** Trusted for authentication
- **Information exchanged:** Assertions
- **Failure responsibility:** Provider
- **Availability dependency:** High: sign-in
- **Security exposure:** Compromise affects all users
- **Contract boundary:** OIDC or SAML
- **Authoritative for:** Yes: authentication

### Observability provider

- **Business ownership:** Vendor
- **Data ownership:** None
- **Authentication relationship:** Ingest key
- **Authorization relationship:** None
- **Trust level:** Receives only filtered data
- **Information exchanged:** Telemetry
- **Failure responsibility:** Vendor
- **Availability dependency:** Low
- **Security exposure:** Data leakage
- **Contract boundary:** Export protocol
- **Authoritative for:** No

### Cloud infrastructure provider

- **Business ownership:** Vendor
- **Data ownership:** None
- **Authentication relationship:** Cloud IAM
- **Authorization relationship:** Hosts
- **Trust level:** Foundation trust
- **Information exchanged:** All data encrypted
- **Failure responsibility:** Shared responsibility
- **Availability dependency:** Critical
- **Security exposure:** Misconfiguration
- **Contract boundary:** Contract
- **Authoritative for:** No
