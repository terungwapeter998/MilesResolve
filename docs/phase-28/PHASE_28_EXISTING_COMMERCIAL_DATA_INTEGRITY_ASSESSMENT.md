# Existing commercial data

There was none: no commercial tables existed. The migration only creates tables, seeds two permissions and six entitlement kinds, and adds triggers to seven existing tables. It alters and deletes no existing row.

Existing workspaces have no subscription and are therefore not limited. Usage is counted from the moment of migration; earlier activity is not backfilled.

Risk: the triggers run inside existing writes (messages, AI tasks, members, connectors, operations, workflow runs). A fault in one would block that write. Apply on a throwaway database first.
