# Intake

Off until a workspace switches it on; earlier messages are ignored. Each accepted receipt: joins the case of the same sender and connection active within 72 hours (or resolved within the reopen window, which reopens it); after closure, a new case linked `follow_up_of`; otherwise a new case.

One receipt has one case (primary key). Duplicate deliveries are refused upstream by provider message id. An advisory lock per sender stops concurrent intake making two cases. A failure is recorded; after five attempts the message is set aside, alerted and can be retried. A message without a sender becomes its own case.

Two different problems from one sender inside 72 hours join one case until an agent splits it.
