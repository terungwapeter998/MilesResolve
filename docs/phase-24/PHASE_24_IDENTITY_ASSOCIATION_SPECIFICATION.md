# Phase 24: identity

Phase 9 remains the authority. Continuity reads the message's customer link and whether the sender address is a
**verified** identifier of that customer. It creates no link, verifies nothing and merges no record.
Endpoint verification, reassignment and revocation happen in Phase 9. After a customer merge, existing conversations
keep the earlier record's id; following merges is not implemented.
A sender address on email or webhook is a claim by the channel; spoofed email is a residual risk of same-sender
continuity.
