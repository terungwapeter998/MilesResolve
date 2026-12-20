# Stakeholder and Actor Model

| Field | Value |
|---|---|
| Document ID | P1-D11 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | MRS-SEC-001 to 003 |
| Related decisions | None |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 11; directive §8. These are business responsibilities; Program II turns them into an access-control model.

## Actors

### End customer

- **Identity:** Unverified until checked per action
- **Business responsibility:** Raise and track own issue
- **Trust level:** Untrusted
- **Tenant scope:** One tenant, own records
- **Permitted operations:** Send messages, request actions
- **Prohibited operations:** Approve actions; see others' data
- **Authentication:** Channel-dependent verification
- **Authorization:** Level demanded by the action
- **Accountability:** Own statements
- **Expected interactions:** Chat, email, form

### Customer support agent

- **Identity:** Named user
- **Business responsibility:** Handle cases
- **Trust level:** Authenticated, limited
- **Tenant scope:** One tenant, assigned queues
- **Permitted operations:** View case data, propose, approve low limits
- **Prohibited operations:** Exceed limits; change policy
- **Authentication:** SSO, MFA if approving
- **Authorization:** Role permissions
- **Accountability:** Own decisions
- **Expected interactions:** Workspace

### Senior support agent

- **Identity:** Named user
- **Business responsibility:** Handle exceptions
- **Trust level:** Authenticated
- **Tenant scope:** One tenant
- **Permitted operations:** Higher approval limits, identity review
- **Prohibited operations:** Approve own request where separation applies
- **Authentication:** SSO and MFA
- **Authorization:** Role with limits
- **Accountability:** Own approvals
- **Expected interactions:** Workspace

### Supervisor

- **Identity:** Named user
- **Business responsibility:** Oversee work and risk
- **Trust level:** Privileged
- **Tenant scope:** One tenant or team
- **Permitted operations:** Higher approvals, reassign, emergency stop
- **Prohibited operations:** Edit evidence; bypass policy
- **Authentication:** SSO and MFA
- **Authorization:** Supervisor role
- **Accountability:** Team outcomes and approvals
- **Expected interactions:** Workspace, queues

### Tenant administrator

- **Identity:** Named user
- **Business responsibility:** Configure tenant
- **Trust level:** Privileged within tenant
- **Tenant scope:** One tenant
- **Permitted operations:** Users, connectors, configuration within floors
- **Prohibited operations:** Lower platform floors; act cross-tenant
- **Authentication:** SSO and MFA
- **Authorization:** Admin role
- **Accountability:** Configuration changes
- **Expected interactions:** Admin console

### Tenant owner

- **Identity:** Named user
- **Business responsibility:** Accountable for tenant
- **Trust level:** Privileged within tenant
- **Tenant scope:** One tenant
- **Permitted operations:** Appoint admins, approve risk settings and support access
- **Prohibited operations:** Change platform rules
- **Authentication:** SSO and MFA
- **Authorization:** Owner role
- **Accountability:** Tenant risk acceptance
- **Expected interactions:** Admin console

### Platform operator

- **Identity:** Named staff
- **Business responsibility:** Run the platform
- **Trust level:** Privileged, restricted
- **Tenant scope:** Metadata across tenants
- **Permitted operations:** Operate, deploy, diagnose
- **Prohibited operations:** Read business data without exceptional access; approve actions
- **Authentication:** MFA, managed device
- **Authorization:** Operator role
- **Accountability:** Operational changes
- **Expected interactions:** Operations tools

### Platform security administrator

- **Identity:** Named staff
- **Business responsibility:** Security policy and response
- **Trust level:** Highly privileged
- **Tenant scope:** Platform rules
- **Permitted operations:** Set floors, revoke, suspend
- **Prohibited operations:** Hold tenant business authority
- **Authentication:** MFA, separate account
- **Authorization:** Security role, dual control
- **Accountability:** Security decisions
- **Expected interactions:** Security tooling

### Integration service

- **Identity:** Workload identity
- **Business responsibility:** Move data with providers
- **Trust level:** Authenticated workload
- **Tenant scope:** Per tenant binding
- **Permitted operations:** Declared connector operations
- **Prohibited operations:** Any undeclared operation
- **Authentication:** Short-lived workload credentials
- **Authorization:** Per operation
- **Accountability:** Owning team
- **Expected interactions:** APIs, webhooks

### AI model provider

- **Identity:** External organization
- **Business responsibility:** Produce model output
- **Trust level:** Untrusted output
- **Tenant scope:** Only data sent
- **Permitted operations:** Return results
- **Prohibited operations:** Initiate calls or hold authority
- **Authentication:** Our credential to them
- **Authorization:** None granted to it
- **Accountability:** Contract
- **Expected interactions:** Gateway requests

### External business system

- **Identity:** External organization
- **Business responsibility:** System of record
- **Trust level:** Trusted for own facts after authentication
- **Tenant scope:** Per tenant connection
- **Permitted operations:** Supply facts, perform requested operations
- **Prohibited operations:** Define our permissions
- **Authentication:** Signed or authenticated channel
- **Authorization:** Scopes granted by tenant
- **Accountability:** Its owner
- **Expected interactions:** Connectors

### Automated workflow worker

- **Identity:** Workload identity
- **Business responsibility:** Run approved workflows
- **Trust level:** Authenticated workload
- **Tenant scope:** Tenant of the current task
- **Permitted operations:** Execute authorized steps
- **Prohibited operations:** Create authorization
- **Authentication:** Workload identity
- **Authorization:** Task-bound
- **Accountability:** Owning team
- **Expected interactions:** Queue, database, providers

### Independent auditor

- **Identity:** Named person
- **Business responsibility:** Examine evidence
- **Trust level:** Authenticated, read-only
- **Tenant scope:** Engagement scope
- **Permitted operations:** Read evidence and configuration
- **Prohibited operations:** Change anything
- **Authentication:** MFA
- **Authorization:** Time-limited grant
- **Accountability:** Audit findings
- **Expected interactions:** Audit views

### Incident responder

- **Identity:** Named staff
- **Business responsibility:** Contain and recover
- **Trust level:** Privileged, temporary
- **Tenant scope:** Incident scope
- **Permitted operations:** Stop, isolate, restore
- **Prohibited operations:** Create business approvals; edit evidence
- **Authentication:** MFA, break-glass
- **Authorization:** Time-limited, reasoned
- **Accountability:** Incident record
- **Expected interactions:** Runbooks, operations tools
## Role and responsibility matrix

| Responsibility | Actors |
|---|---|
| Raise request | End customer |
| Handle case | Agent, senior agent, supervisor |
| Approve within limit | Agent, senior agent, supervisor |
| Stop execution | Supervisor, security administrator, incident responder |
| Configure tenant | Tenant administrator, tenant owner |
| Accept tenant risk | Tenant owner |
| Platform rules | Security administrator, Project Owner |
| Run platform | Platform operator, incident responder |
| Perform external effect | Workflow worker through the gateway |
| Audit | Independent auditor |

## Stakeholders beyond direct actors

Project Owner and Miles Platforms Group; pilot brands; their customers as data subjects; regulators (jurisdictions unconfirmed).

## Stakeholder needs

SN-1 customer: issue fixed and truthfully reported. SN-2 customer: data seen only by the entitled. SN-3 agent: reliable context, less repetition. SN-4 supervisor: approve, limit, stop. SN-5 tenant administrator: safe configuration. SN-6 auditor: reconstruct events. SN-7 operator: detect, recover, change safely. SN-8 owner: accept on evidence.
