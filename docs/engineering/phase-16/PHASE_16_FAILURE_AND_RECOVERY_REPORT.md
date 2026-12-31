# Failure behaviour (designed, not tested)

| Failure | Behaviour |
| --- | --- |
| Database unreachable | Requests fail; nothing is permitted |
| Business decision missing or unsettled | No permit |
| Revocation during a change | Waits for, or stops, it through the authority lock |
| Worker stops after using a grant | The action becomes unknown, or retries if idempotent, as before |
| Approval or grant expires | Ask again |
| Clock skew | Times are the database's |
