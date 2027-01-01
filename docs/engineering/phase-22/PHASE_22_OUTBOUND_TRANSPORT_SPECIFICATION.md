# Transport (`libs/transport/src/https.ts`)

HTTPS only; no redirects followed; address checked inside the connection's own name lookup; private, loopback, link-local, mapped, Teredo and 6to4 ranges refused; default 10 s (connectors 20 s); answer capped (connectors 4 MiB). One connection per call, no pooling. Cancellation by timeout only. No outbound proxy or network egress rule exists.
