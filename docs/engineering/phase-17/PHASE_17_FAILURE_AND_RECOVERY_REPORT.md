# Failure behaviour (designed, not tested)

| Failure | Behaviour |
| --- | --- |
| Worker dies during a move | rollback; moved on the next pass |
| Worker down | runs wait; timers apply late |
| Database unavailable | nothing moves |
| Dies while sending | execution marks unknown or retries, unchanged |
| Run keeps erroring | backed off, then set aside and alerted |
