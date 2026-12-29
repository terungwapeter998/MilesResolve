# Tool authorization

Written 2026-12-22 by the implementing agent. Not independently reviewed.

Registry in `domain/rules.ts`: `customer.context.read` (READ), `reply.propose` (PROPOSE), `reply.send` and `refund.issue` (FORBIDDEN). No tool is EXECUTE. `authorizeTool` refuses an unregistered name, a forbidden level, arguments outside the schema, or a permission the acting person lacks.
**No workload currently offers a tool to a model**, so tenant and resource checks for a tool call are not yet exercised. They must be added with the first tool.
