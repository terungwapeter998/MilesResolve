# Resolution pipeline

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

Code: `modules/customer/application/resolve.ts`, in one tenant transaction.
1. Intake authenticates the sender's system, fixes the tenant and stores the claimed sender (`app.interaction_sender`).
2. The worker passes it to BC-04. No named sender: nothing happens.
3. Unregistered or revoked source: `INSUFFICIENT_EVIDENCE`, nothing stored.
4. Normalise; lock each identifier value (sorted) so concurrent assertions take turns.
5. Record evidence; a repeat returns the earlier decision.
6. Retrieve candidates: only customers holding one of the exact values, at most 20.
7. Apply the rules; write the decision.
8. Associate only for the three associating outcomes; add identifiers (only the provider's own becomes verified), the display name and the interaction link.
9. Raise duplicate candidates; publish events in the same transaction.

A failure rolls back everything and the event is retried or parked (Phase 8).
