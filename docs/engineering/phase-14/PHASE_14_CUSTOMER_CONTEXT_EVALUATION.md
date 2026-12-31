# Customer context and identity evaluation

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

Capability `identity_decision` runs the pure matching rules on case data: no database, no records, fully reproducible. Expected
fields `outcome` and `customerId` (`none` when unassociated). False association shows as a failed critical case; seed cases
cover S016-S018 and S021.
Not covered: the database resolution path, context assembly, authorization, freshness and minimisation (S019-S020, S022-S030).
Evaluation gives no authority to merge or link.
