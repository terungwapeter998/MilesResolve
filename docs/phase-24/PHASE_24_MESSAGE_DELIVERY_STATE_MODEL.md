# Phase 24: delivery states

Derived from the Phase 18 action: awaiting_approval VALIDATED; approved QUEUED; executing DISPATCHING; retrying
RETRY_SCHEDULED; accepted and succeeded PROVIDER_ACCEPTED; denied, rejected, cancelled CANCELLED; failed FAILED;
expired EXPIRED; anything else UNKNOWN.

**DELIVERED, READ and FAILED by report:** a gateway posts to `/receipts/v1/<connection id>`, signed with that
connection's secret. A report counts only for a reply that answers a message of the same connection, and only once the
reply was sent. Read outranks delivered outranks failed. Whoever holds the secret is trusted.

**Web chat** is separate: "fetched it" (the page asked) and "showed it" (the page was visible). Neither means read.
