# Threat model

| Threat | Control | Residual |
| --- | --- | --- |
| Cross-tenant execution | Signed token, forced RLS | Untested |
| Forged or reused approval | Approval rows bound to action, arguments and destination digests | |
| Parameter substitution | Request columns immutable; digest checked | |
| Requester loses permission | Re-check at send | |
| Agent sends on its own | Suggestions only | |
| SSRF, redirect | Operator-set addresses, address filter, no redirects | |
| Forged or replayed callback | HMAC, time window, unique message id | Secret holder can lie |
| Malicious status answer | Size limit, fixed shape, id match | Receiver can lie |
| Duplicate effect | Keys, fence, no blind retry | Depends on receiver |
| Retry storm | Bounded attempts, breaker | Per destination only |
| Operator abuse | Operator writes need a second-factor session and are recorded | Operator can redirect future approvals, which then refuse |
| Secret leakage | Files, references only in the database, nothing logged | Log canary not run |
| Tenant administrator approves alone | Requester excluded | One other administrator suffices |
| Supply chain | No new dependency | |
