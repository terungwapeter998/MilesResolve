# Deployment and rollback

1. Apply the migrations in `db/manifest.txt` order; this one is last. Try it on a copy first: it has never been applied.
2. Deploy console and worker **with** the migration: the new claim query calls a function the migration creates.
3. Enforcement is off.

Rollback: forward only. Turn enforcement off with a newer rule. Returning to the previous application code is possible with the migration in place, because the gate does nothing until enforced.
