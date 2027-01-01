# Existing data model

Workspace-keyed tables with forced row security. Customers, receipts, operations and memberships are referenced by id, not copied. Nothing represented a case. Sender addresses are personal data erased by retention, so a case stores only a SHA-256 of the sender key.
