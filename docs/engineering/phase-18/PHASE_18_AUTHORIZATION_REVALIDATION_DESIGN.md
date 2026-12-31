# Revalidation at send

Checked by the database when the action is claimed: tenant active (token); type, rule and endpoint active; arguments valid; amount and daily limit; approval window open; rule version unchanged; enough approvals bound to the same arguments digest and destination digest; destination unchanged; workflow run still waiting and not suspended; **requester still holds `action.request`** (new); Phase 16 grant where enforced.

Not checked: whether the business object changed at the receiver since approval; step-up beyond what Phase 16 requires; a tenant entitlement (none exists). Verification settings are not part of the approved destination digest: only an operator changes them, and they do not change where the action goes.
