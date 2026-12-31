# Authorization

The runner has no principal and cannot approve, sign or release. Actions it requests are in the starter's name, need other people's approval and, where Phase 16 enforcement is on, the starter's release.

Workflow controls use Phase 6 permissions directly: they are not Phase 16 operations. Suspend and terminate need `workflow.operate` and `action.approve`.
