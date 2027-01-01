# Webhooks

`POST /ingest/v1/providers/<installation id>`, 256 KiB, per-address and per-installation limits.

| Provider | Signature | Time check | Source |
| --- | --- | --- | --- |
| Stripe | HMAC-SHA256 hex over `t.body` | 5 minutes | docs read |
| Shopify | HMAC-SHA256 base64 over body | **none offered** | docs read |
| Zendesk | HMAC-SHA256 base64 over timestamp + body | 5 minutes, this platform's choice | docs read |
| Paystack | HMAC-SHA512 hex over body | none | **not checked** |

Replay: the digest of the signed body is unique per installation. A replay without a time check can at most cause one more read. Unknown installation and bad signature answer alike. Unreadable genuine bodies are recorded as ignored.
