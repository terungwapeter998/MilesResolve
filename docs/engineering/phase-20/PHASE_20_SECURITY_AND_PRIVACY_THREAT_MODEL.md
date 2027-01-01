# Threats

| Threat | Control | Residual |
| --- | --- | --- |
| Cross-tenant access | row security | untested |
| Reading others' restricted cases | policy | evidence readers |
| Note sent to customer | separate table | an agent can paste text into a reply; approver must catch it |
| Writing to a stranger | reply must answer the case's message | an agent may attach any message to a case, then reply |
| Closing falsely | requirements | categories may require nothing |
| Priority or SLA manipulation | computed; manager override recorded | category choice sets impact |
| Escalation suppression | automatic, not cancellable | left unacknowledged |
| Prompt injection | models write nothing here | a persuaded human |
| Stored XSS | text nodes only | |
| Resource exhaustion | page limits | no case creation limit; a sender flood makes one case per 72 hours per sender |
| Personal data in notes | erased with the customer | subjects and resolution summaries of unidentified customers stay; summaries are never erased |
