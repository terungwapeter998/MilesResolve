# Threats

| Threat | Control | Residual |
| --- | --- | --- |
| SSRF, DNS rebinding, redirects | fixed hosts, label-only account, in-lookup address check, no redirects | no egress firewall |
| Credential sent elsewhere | file name bound to connector and account | an admin choosing among files of the same account |
| Credential leak | names only in data and logs | process memory, file permissions |
| Forged webhook | provider signature | Paystack unchecked |
| Replay | digest, time window | none for Shopify beyond digest |
| Poisoned records, injection text | stored as text, given to no model | a later phase that reads them must treat them as untrusted |
| Malicious pagination link | only the cursor is taken | |
| Resource exhaustion | size, page, rate caps | shared runner loop |
| Malicious adapter or dependency | code review; no SDKs | no signing or provenance |
| Mapping abuse | path pattern, two people | |
| Agent misuse | no tool exists | |
| Cross-tenant | row security | untested |
