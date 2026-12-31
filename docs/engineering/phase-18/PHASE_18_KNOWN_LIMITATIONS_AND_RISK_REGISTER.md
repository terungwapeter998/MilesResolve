# Risks and limitations

| ID | Risk | Severity |
| --- | --- | --- |
| R1 | Nothing compiled, applied or run | Critical |
| R2 | Triggers on `app.operation` are re-arranged and four phases of triggers now interact | Critical until tested |
| R3 | The new permission re-check runs on every send; if it cannot read memberships, sending stops | High |
| R4 | No named provider; receiver contract exercised by nothing | High |
| R5 | Effects happen once only if the receiver honours the key | High |
| R6 | `reply.send` has none of the Phase 18 additions | Medium |
| R7 | One slow receiver delays other work in a worker | Medium |
| R8 | A callback that arrives while a retry is scheduled is not applied until the retries end | Low |
| R9 | No retention for actions, evidence, callbacks | Medium |
| R10 | Approvers who lose their role still count | Medium |
| R11 | No independent review | High |
