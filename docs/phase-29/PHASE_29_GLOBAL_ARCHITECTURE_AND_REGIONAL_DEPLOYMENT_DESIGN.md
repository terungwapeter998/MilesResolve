# Architecture: independent regional cells

Each region is a full, separate installation (processes, database, secrets). A database knows which region it is (`region-here`, written once) and refuses workspaces assigned elsewhere.

| Option | Decision |
|---|---|
| Single global deployment | cannot hold data in a region |
| Central control plane + data planes | deferred: no second region and no need yet for global tenant data |
| Regional cells | chosen: no cross-region data path to secure |
| Active-passive | deferred: needs replication infrastructure |
| Active-active | rejected: invariants rely on one serialising database |

Not built: global directory or routing (a customer is given their region's address), DNS, load balancing, WAF, provisioning code, any second region. Compose describes one cell; another cell is another copy with its own `deploy/secrets`.
