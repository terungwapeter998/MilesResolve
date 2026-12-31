# Deployment

Apply migrations in manifest order (Phase 16's first), then deploy console and worker together. Workflows stay as the platform switch had them.

Rollback: forward only. An earlier worker cannot move runs in the new states, so do not use the new step kinds if you may need to roll back.
