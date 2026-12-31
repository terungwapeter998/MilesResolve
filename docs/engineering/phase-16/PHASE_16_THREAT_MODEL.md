# Threat model

"Control" is what the code does. **No control below has been verified by a test.**

| ID | Threat | Severity | Control | Residual |
| --- | --- | --- | --- | --- |
| T01 | Another workspace's record | Critical | Row-level security; resource lookup by workspace | Untested |
| T02 | Calling a function without rights | High | `app.require` in triggers | Untested |
| T03 | Forged or altered permit | Critical | Grant rechecks everything; records immutable | The recorded outcome is the application's |
| T04 | Self-approval, delegated self-approval | Critical | Vote guard | Two identities of one person |
| T05 | Approval or grant replay | High | Unique vote, consumed state, single use | Untested |
| T06 | Changed parameters after approval | Critical | Payload digest | Only actions are bound to real parameters |
| T07 | Stale authority | High | Rechecked at use, authority locks | A claimed send is not recalled |
| T08 | Agent privilege | High | Machines refused at high risk | Untested |
| T09 | Prompt injection asking for an action | High | Models have no principal and no path to vote | |
| T10 | Request flooding | Medium | 120 decisions a minute per principal | Other endpoints have no limit of their own |
| T11 | Weak step-up | High | Second factor required | No freshness: see the step-up contract |
| T12 | Database owner tampering | High | None added | Records are not externally anchored |
| T13 | Probing through reasons | Low | Records visible to their owner and holders of authorization.read | Reasons name the failed check |

Recovery for each: set a rule with `enabled = false`, revoke grants, or remove the role.
