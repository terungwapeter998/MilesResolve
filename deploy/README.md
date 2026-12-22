# Running MilesResolve intake and delivery

**Not yet run: the container files have never been built.** The processes, migration runner and provisioning step are tested
directly against PostgreSQL.

1. Create `deploy/secrets/` (ignored by git) with one file each: `postgres`, `mr_app`, `mr_platform`, `mr_ingress`,
   `mr_relay`, `mr_maintenance` (random, 16+ characters), `token.key` (`openssl rand -hex 32`), `token.kid` (`k1`),
   and a directory `connections/` for webhook secrets.
2. `docker compose -f deploy/compose.yaml up --build`
3. Create a tenant and activate it (Phase 5), then a connection, as `mr_platform`:
   `INSERT INTO app.inbound_connection (tenant_id, channel, label, secret_ref) VALUES (:tenant, 'webhook', 'name', 'tenant/name');`
   and write its secret (32+ bytes) to `deploy/secrets/connections/tenant/name`. To rotate, keep the old one as `name.previous`.

**Behind a proxy, all senders share one address**, so the per-address limit (`MR_MAX_PER_IP_PER_MINUTE`, default 1200) becomes
a total limit: raise it there and limit per sender in the proxy.

A database that was built by the earlier test fixture: `python tools/db/migrate.py --mark <path>` for each migration it
already has, then run `migrate.py`.
