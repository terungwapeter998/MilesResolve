# Phase 24: handoff

**Channel:** `ready` to `completed` or `cancelled`; expiry (1 to 72 hours) is checked at use. 120-bit code shown once,
stored as SHA-256. Redeeming requires an agent, the offered channel, a message received after the offer. One open
offer per conversation and channel; a new one replaces it. The source conversation is untouched until completion.
Of the directive's states, validating, authorization, dispatch and acceptance states do not exist: the agent gives the
code to the customer outside this protocol.

**Automated to human:** `handling` with an epoch. Taking, releasing; another person's needs `support.manage`.
Team-to-team and agent availability are Phase 20 assignment, unchanged.
