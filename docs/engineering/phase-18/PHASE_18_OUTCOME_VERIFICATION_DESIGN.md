# Verification

Modes per endpoint: none, lookup, callback, both. Without it, success is labelled `acknowledged`.

Precedence: the first authenticated `completed` or `failed` settles an open action. `pending`, `not_found` and unreadable answers settle nothing. A later opposite answer does not overwrite; it sets the disputed flag, records it and raises a critical alert. A person's reconciliation settles only `unknown`.

Lookups: first after 30 s, doubling with jitter to hourly, at most 20, within the endpoint's window (default 24 h). Then `unknown`. Reading a receiver's resource to compare business state is not built.
