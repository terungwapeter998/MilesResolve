# Webhook security

- `t=<seconds>,v1=<HMAC-SHA256 of "t.body">`; receivers reject older than 300 s and compare in constant time.
- Secret shown once; rotation signs with old and new for 24 hours.
- Destinations: HTTPS only, private and local addresses refused inside the connection's own DNS lookup, no redirects, response discarded (`libs/transport`).

Open: any public HTTPS port is allowed; no proof the workspace owns the address; no network-level egress rule; DNS rebinding protection relies on the in-process check. Removing an address is the revocation: there is no separate compromise action.
