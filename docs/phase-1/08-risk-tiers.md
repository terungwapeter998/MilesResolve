# Risk-Classified Operation Model

| Field | Value |
|---|---|
| Document ID | P1-D17 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | MRS-DEC-004, MRS-DEC-005 |
| Related decisions | None |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 17; directive §13. **Tiers classify risk. They grant no permission.** Actions within one tier can differ.

## Tiers

### Tier 0

- **Operation class and example:** Read-only: retrieve order status
- **Impact:** Disclosure if wrong customer
- **Reversibility:** Nothing changes; disclosure is irreversible
- **Authorization:** Permission and customer verification for personal data
- **Human approval:** No
- **Execution restrictions:** Tenant and customer scope; rate limits
- **Verification:** Source and time of data
- **Audit:** Access recorded
- **Failure response:** Say unknown or escalate
- **Automation eligibility:** L1 and up
- **Risk acceptance authority:** Tenant owner

### Tier 1

- **Operation class and example:** Low-risk internal: categorize, route
- **Impact:** Delay or misrouting
- **Reversibility:** Fully reversible
- **Authorization:** Role or service permission
- **Human approval:** No
- **Execution restrictions:** Internal state only
- **Verification:** Sampled quality
- **Audit:** Change recorded
- **Failure response:** Default queue
- **Automation eligibility:** L4 after evaluation
- **Risk acceptance authority:** Tenant administrator

### Tier 2

- **Operation class and example:** Customer-facing: send informational response
- **Impact:** Misinformation, disclosure
- **Reversibility:** A sent message cannot be recalled
- **Authorization:** Policy permits topic and channel
- **Human approval:** Yes at L2 and L3; approved template or evaluated scope at L4
- **Execution restrictions:** Grounded sources; no outcome claims beyond state
- **Verification:** Delivery status and content record
- **Audit:** Message, sources, approver
- **Failure response:** Hold and escalate
- **Automation eligibility:** L4 per topic after evaluation
- **Risk acceptance authority:** Tenant owner

### Tier 3

- **Operation class and example:** Financial or account-changing: refund, address change
- **Impact:** Money or account harm
- **Reversibility:** Often irreversible or costly
- **Authorization:** Deterministic authorization with limits and customer verification
- **Human approval:** Yes by default; L4 only under explicit capped policy
- **Execution restrictions:** Single intent, idempotency, cumulative limits, stop switches
- **Verification:** Independent read-back required
- **Audit:** Full evidence chain
- **Failure response:** Unknown, reconcile, no blind retry
- **Automation eligibility:** L3 first; L4 small capped amounts after evidence
- **Risk acceptance authority:** Tenant owner and Project Owner for platform limits

### Tier 4

- **Operation class and example:** Legal, safety or regulated decisions
- **Impact:** Severe or legal
- **Reversibility:** Often irreversible
- **Authorization:** Specialized authority outside the platform
- **Human approval:** Always, by qualified person
- **Execution restrictions:** Platform assists only; no automated execution
- **Verification:** Defined by the specialized authority
- **Audit:** Full chain plus qualification record
- **Failure response:** Stop and escalate
- **Automation eligibility:** Not eligible
- **Risk acceptance authority:** Not accepted by this platform without separate approval
## Action-specific assessment

Each action type scores five factors from 0 to 3: financial exposure, reversibility, data sensitivity, customer impact, fraud attractiveness. The tier is set by the class above and **raised**, never lowered, when any factor scores 3 (to at least tier 3) or legal or safety aspects exist (tier 4). The record names the factors, limits, verification rule, approver role, maximum autonomy level and who accepted the risk. Actions without a record are not executable.

| Candidate action | Initial tier | Reason or condition |
|---|---|---|
| Retrieve order or tracking status | 0 | Personal data: customer verification required |
| Product information answer | 2 | Grounding required |
| Categorize, prioritize, route | 1 | Priority rules deterministic; model signal advisory |
| Send approved informational response | 2 | Recipient verification |
| Return eligibility statement | 2 | A statement customers rely on: policy decision required |
| Create return authorization | 3 | Creates a tenant obligation |
| Refund | 3 | Money; cumulative limits |
| Address change before shipment | 3 | Fraud vector; strong customer verification; time-critical |
| Subscription change or cancellation | 3 | Account and billing |
| Replacement shipment | 3 | Goods of value |
| Customer identity merge | 3 | Discloses data; hard to reverse |
| Legal complaint, injury or safety report | 4 | Escalate only |
