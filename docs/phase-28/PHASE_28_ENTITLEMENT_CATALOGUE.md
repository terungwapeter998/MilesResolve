# Entitlement catalogue

| Key | Type | May be hard | Counted when |
|---|---|---|---|
| seats | count | yes | membership invited or active |
| connectors | count | yes | installation not decommissioned |
| ai_tasks | period | yes | task succeeds; reserved at queueing |
| messages_received | period | no | message stored |
| messages_sent | period | no | reply confirmed succeeded |
| workflow_runs | period | no | run succeeds |

Code refers to keys, never to plan names. Also metered but not sellable: `ai_input_tokens`, `ai_output_tokens`.
