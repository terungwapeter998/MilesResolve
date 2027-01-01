# Phase 23: validation (`config-validator-1`)

| Level | Examples |
|---|---|
| structure | malformed, unknown_field, invalid_field |
| semantic | cycle, unreachable, missing_connection, duplicate_edge |
| dependency | unknown_operation, operation_disabled, no_published_policy, unknown_event |
| runtime | unsupported_node, cannot_join, cannot_order, policy_engine_refused |
| business | response_after_resolution, action_without_approval (warning) |
| resource | too_large, too_many_steps |
| test | test_failed, test_invalid, test_required |
| publication | state, promotion order, staleness, grant (database) |

No separate security level: permissions and row security enforce access, and code cannot be expressed. Each
finding has a code, severity, level, message, remedy and node or field. The database refuses submission without a
zero-error report naming the exact digest (C-60).
