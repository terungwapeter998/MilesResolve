# Capacity

**No capacity figure has been measured.** Limits in the configuration are not capacity.

Workload units: messages received, events delivered, AI tasks, actions sent, connector records synced, console requests.

Expected first limits, by reading the code: (1) the worker delivers events one at a time per process, so add processes;
(2) database connections = pool size × pools × processes against `max_connections`; (3) gauge and analytics queries grow with
data; (4) AI provider quotas; (5) one database host for everything.

To measure: rows and index growth per message, queries over 100 ms, events per second per worker, connections at peak.
Scale workers and edges horizontally (claims are safe); the rate limiter then counts per instance.
