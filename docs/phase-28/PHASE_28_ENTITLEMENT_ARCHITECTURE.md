# Entitlement architecture

`commercial.effective(tenant, key)` is the only decision. Order:

1. Ended or suspended subscription: enforceable keys are zero.
2. Approved, unrevoked grant in its window (largest wins).
3. Plan limit of the subscribed version.
4. Otherwise not limited.

Entitlement never grants permission: authorization is checked separately and first. It never gates isolation, audit, authorization, reading, erasure or inbound intake.

No caching: each enforced write asks the database. Count limits take an advisory lock; period limits update one counter row conditionally.

Platform-mandated and contract precedence levels are not separate: a contract is a plan version or a grant. Promotions and tenant configuration do not affect entitlements.
