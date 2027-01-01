# Phase 24: attack surface

| Surface | Who can reach it | Control |
|---|---|---|
| `GET /chat`, `chat.js`, `chat.css` | anyone | static; strict content security policy |
| `POST /chat/v1/open` | anyone | 144-bit single-use secret, expiry |
| `POST /chat/v1/send`, `poll`, `end` | holder of a session secret | database guard, idle and absolute expiry, message caps |
| all chat requests | anyone | per-address limiter, in-flight cap, 12 KB body, JSON content type only |
| `POST /chat/v1/attach` | holder of a session secret | 1 MB, type by content, five per session, quarantine until scanned |
| `POST /receipts/v1/<connection>` | holder of the connection's secret | signature, freshness, rate limit, 1 KB |
| the virus scanner | runs on customers' bytes | operator's program, no shell |
| `/api/continuity/*` | signed-in staff | permissions and row security |
| link given to the customer | whoever holds it | **forwarding or theft gives the session** |
| database login `mr_ingress` | the intake process | columns of its own workspace's sessions; `chat_route` readable across workspaces (two ids) |

Open: no bot challenge, no per-workspace cap on chat volume beyond the session caps, and the per-address limiter
sees the proxy's address behind Caddy, so all customers share one bucket. Not penetration tested.
