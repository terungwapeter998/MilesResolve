# Adapter contract

`Provider`: manifest, headers(token), listPath(cursor), getPath(id), page(body, headers) → records and next cursor or null if unreadable, one(body), genuine(secrets, headers, body, now), hook(body, headers) → record id or null. No adapter performs I/O.

Errors: authentication, permission, not_found, rate_limited, provider_error, timeout, network, blocked_address, invalid_response, no_credential.
