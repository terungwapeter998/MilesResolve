# Human approval

**Actions** use the existing approvals: different people, not the requester, bound to the payload.

**Other operations** use `app.authz_request` and `app.authz_vote`. A vote records who, when, the reason, the fingerprint and that a second factor was used. Votes are never edited.

An approval counts only while the approver is active and still holds the permission. A consumed request cannot be used again.

Not built: ordered approval chains, a named approver role per operation, supervisor relationships, and a session reference in the evidence.
