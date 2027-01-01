# Isolation

Forced row security on every table; case visibility also by permission and restricted queue; child rows follow the case. Workspace comes from the token. The worker's maintenance login reads workspace ids, states and timestamps across workspaces.

Known: evidence readers see case history and notes' metadata regardless of queue restriction; case numbers are per workspace. **Untested.**
