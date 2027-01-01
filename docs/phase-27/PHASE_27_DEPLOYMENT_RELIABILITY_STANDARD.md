# Deployment

1. Back up and record it. 2. Migrations expand only; never edit an applied one (enforced). 3. `setup` migrates and provisions.
4. Start services with `MR_VERSION` set; wait for healthy. 5. `smoke.ts`. 6. Watch error ratio and backlog for 30 minutes.
7. Roll back by running the previous image; the schema stays.

No canary, blue-green or automatic rollback exists. `restart: unless-stopped` restarts crashes, not unhealthy containers.
Image tags for PostgreSQL, Keycloak and Caddy are not pinned by digest.
