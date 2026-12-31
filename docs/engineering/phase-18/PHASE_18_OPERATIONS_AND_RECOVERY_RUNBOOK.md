# Runbook

| Alert | Do |
| --- | --- |
| Unknown outcomes | Check the receiving system, reconcile with how you checked. Never resend first |
| Unconfirmed | Check status address, secret, receiver; "Check now"; or stop checking and reconcile |
| Not being sent | Worker running? Destination paused? Grant missing? |
| Disputed | Read the evidence, establish the truth at the receiver, record a verification; correct with a new action |
| Destination paused | Fix it, then Reset, or wait five minutes |
| Callbacks not applied | Check the worker |

Rotate a secret by keeping the old one as `<ref>.previous` until the other side uses the new one.
