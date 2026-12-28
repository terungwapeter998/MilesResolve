# Interaction ingestion: signed webhook and forwarded email

Status: written by the development agent for this phase; not independently reviewed. This is the platform's own contract. **No external provider is integrated.**
Email arrives the same way: a mail forwarder POSTs the raw message as `message/rfc822` to an `email` connection, signed identically.
The platform does not receive SMTP, and no forwarder has been set up.

`POST /ingest/v1/webhooks/<connection id>`, `content-type` `application/json` (webhook) or `message/rfc822` (email), body at most 256 KiB.
Headers: `x-mr-message-id` (8 to 128 of `A-Za-z0-9_:-`; no `.`, which separates the signed fields), `x-mr-timestamp` (Unix seconds, within 300 s),
`x-mr-signature: v1=<hex HMAC-SHA256(secret, "v1.<timestamp>.<message id>.<raw body>")>`. Secrets are at least 32 bytes; two are accepted during rotation.

| Response | Meaning | Stored |
|---|---|---|
| 202 accepted | receipt, event and deliveries committed | yes |
| 202 quarantined | authentic but unreadable: not a JSON object, or mail without a header block naming a sender; no event | yes, for review |
| 200 duplicate | same message and content already stored | unchanged |
| 409 conflict | same message id, different content | first one kept |
| 401 | unknown or revoked connection, bad or stale signature (indistinguishable) | nothing |
| 404, 405, 413, 415 | wrong path, method, size, or the other channel's content type | nothing |
| 429 | over the connection's or the sender address's per-minute limit, or the tenant has 100,000 deliveries waiting | nothing |
| 503 | suspended tenant or any internal failure; retry | nothing |

States: authenticated and validated exist only in the request; persisted and accepted are the same commit; queued is a `pending` delivery; processed, failed (retrying), parked are delivery states; quarantined is a receipt status.

Provenance per receipt: connection, message id, body digest and original bytes, content type, signed time (the sender's claim), received time, secret slot, normalization version, correlation id.
Normalization is version 1: transport metadata only; content is not interpreted. Content is untrusted: nothing parses it beyond "is it readable", and no runtime role can read it.
Source time is not trusted for order; conversation ordering is left to Phase 9 and later.

Hosted by `apps/ingest` (timeouts, connection and in-flight limits, optional TLS, secrets from mounted files); see `deploy/`.
