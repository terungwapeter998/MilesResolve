# Privacy and governance

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

Personal data: identifier values, fact values, `interaction_sender`, message bodies. Events and decisions hold ids and codes.
- **Access:** permissions and masking as above; context reads are recorded.
- **Correction:** supersede or unlink.
- **Erasure:** `eraseCustomer` blanks identifier and fact values for the customer and everything merged into it. The worker's next sweep erases the content and sender of their linked messages, **except those under a legal hold**; a released hold lets the following sweep erase them. Not reached: messages never linked to the customer (possible matches), backups, and the decision, evidence and access records (ids only).
- **Retention:** message content follows the connection's period. Customer records follow a per-tenant inactivity period (30 to 3650 days) that is **off until an administrator sets it**. Activity means a new or re-seen identifier, a new fact or relationship, or a linked message. A customer with a held message is kept. Who last set the period is recorded; earlier values are not.
- **Not built:** export, consent or marketing permission (none may be inferred), legal hold for customer records, backup handling, lawful-basis records. No cross-tenant use or training.
These need owner decisions before real data.
