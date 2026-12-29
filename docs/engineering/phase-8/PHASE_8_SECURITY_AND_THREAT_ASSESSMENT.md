# Security and threat assessment

Status: written by the development agent for this phase; not independently reviewed.

| Threat | Control | Tested |
|---|---|---|
| Forged, tampered, replayed webhook | HMAC over timestamp, id and raw body; constant-time; 300 s window; deduplication | yes |
| Verification after parsing | signature checked on raw bytes first | yes |
| Spoofed event | only the owning role may publish a type | yes |
| Consumer or relay forging completion, skipping or un-parking | delivery guard and operator record | yes |
| Oversize, wrong type, event loops | 256 KiB, 8 KiB, depth 8 | yes |
| Secrets or content in logs and errors | codes and ids only; fixed responses | partly (error response and code tests) |
| History rewriting | immutable events, receipts, redrive and erasure logs | yes |
| Acting as another operator | live second-factor session checked by the database for redrive, erasure and holds | yes |

## Open risks
| Risk | Severity (developer view) |
|---|---|
| Request limits are per process and per peer address: a distributed flood passes, and behind a proxy all senders share one | Medium: limit at the edge |
| TLS is optional and off unless configured; a proxy or certificate is required before exposure | High if skipped |
| Secrets are plain files protected by the host; no managed store or rotation schedule | Medium |
| `mr_app` can mark its own tenant's delivery processed or parked without running a handler | Medium: the application is trusted within a tenant |
| Connection setup and revocation by the platform login is not audited beyond the row itself | Medium |
| `mr_platform` can read session token digests (not the tokens) to verify operators | Low |
| Request smuggling defence relies on Node's parser; not assessed | Low |
| Attachments, malware, prompt injection: content is stored and never interpreted | deferred to the consuming phases |
