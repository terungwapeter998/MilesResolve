# Phase 24: residual risks

| Risk | Impact | Owner | Closes when |
|---|---|---|---|
| Latest changes never run | migration or screen may fail | engineering | test campaign passes |
| A chat link forwarded or stolen before use | another person writes into the conversation | support lead | accept, or add a second check |
| Rate limit by address behind the proxy | one abuser slows all chats | engineering | client address or per-session limit at the proxy |
| Same sender on one connection is trusted | spoofed email joins | security | channel authentication assessed |
| A person can join unlinked messages | wrong join | support lead | review of `human_confirmed` |
| Agent step already running finishes after takeover | one late action proposal | engineering | tested or cancelled |
| Placement serialised per workspace, unmeasured | backlog | engineering | load test |
| Preference free text kept after customer erasure | privacy | privacy owner | rule decided |
| Older per-connection grouping still exists | two views disagree | engineering | retired |
| No independent security review | unknown | security | review done |
