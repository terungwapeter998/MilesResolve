# Access

| Action | read | work | manage | configure |
| --- | --- | --- | --- | --- |
| See cases | x | | restricted queues | |
| Create, triage, note, take, reply request, propose | | x | | |
| Reassign others, override priority, lower flags, resolve risk, approve resolution | | | x | |
| Setup | | | | x (second factor) |

support_agent: read, work. support_manager and tenant_admin: all four. Sending a reply also needs `action.request` and an approver with `action.approve`.
