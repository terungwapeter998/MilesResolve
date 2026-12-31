# Approval request states

| From | To | Who |
| --- | --- | --- |
| pending | approved | enough votes |
| pending | rejected | one reject vote |
| pending | cancelled | the requester |
| pending | expired | anyone, after the time |
| pending, approved | revoked | a revoke vote; live grants are revoked too |
| approved | consumed | issuing the grant |

A claim is not a state: it reserves a pending request for one approver for 15 minutes. Expiry is 1 hour by default, 24 at most. Every other transition is refused by the database.
