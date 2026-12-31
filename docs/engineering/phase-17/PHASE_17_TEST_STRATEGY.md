# Test strategy (for the owner to design)

1. Compiles; migration applies fresh and as an upgrade.
2. **Existing definitions and runs behave as before.**
3. Actions are still sent (claim query and triggers changed).
4. Each step kind: success, refusal, timeout.
5. Suspend, resume, terminate, deadline, undo.
6. Two runners; a crash between move and commit.
7. Cross-workspace access.
