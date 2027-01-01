# Phase 23 to Phase 16

Used: `ai.authz_operation`, decisions, requests, votes, grants, `consumeGrant`, `fingerprint`.
Verified: refusal without a grant (C-46), no grant before approval (C-47), editor cannot approve (C-51), used or
foreign grant refused (C-53), critical needs two and the weaker operation is refused (C-55), grant restored when
publication fails (C-49).
Not verified: expiry, revocation and workspace tightening rules for these operations. Phase 16's own suites were not
run against the replaced resource function.
