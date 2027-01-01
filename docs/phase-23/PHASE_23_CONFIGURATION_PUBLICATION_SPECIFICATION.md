# Phase 23: publication

Preconditions: submitted version, validation rechecked, staging passed, grant, publisher holds `config.publish`
with a second factor and the target's permission, `replaces` matches what is active.
One transaction. An advisory lock per configuration serialises publishers.
Events: `configuration.promoted`, `.published`, `.rolled_back`, `.suspended`. No draft, validation or approval events.
Consumers: Phase 17 gets a new definition version, Phase 20 updated SLA rows, Phase 15 a draft.
A workflow name under configuration cannot be defined directly (C-48). Service levels and policies can still be
edited directly by holders of their own permissions, so governance there is **not exclusive**.
