# Technology

Retained: TypeScript on Node and PostgreSQL.

| Alternative | Why not now |
| --- | --- |
| Temporal | Another service to run and secure, and a second durable state; the processes are short linear lists |
| Queue-driven state machine | Still needs the database state; adds a broker |

Forward-only branches and parallel tasks and signals fit the list. Revisit if child workflows, parallel actions, loops or high volume are needed.
