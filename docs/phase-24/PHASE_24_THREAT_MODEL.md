# Phase 24: threat model

| Threat | Control | Test | Residual |
|---|---|---|---|
| Cross-tenant read or change | row security | S-037 | |
| Merging two people | customer rule | S-011, S-023 | unlinked messages can be joined by a person |
| Reassigned or shared address | conflict rule | S-005 | until Phase 9 links it, same-sender continues |
| Spoofed sender | verification needed across channels | S-019 | same-sender on one connection trusts the channel |
| Code guessing, replay, theft | 120 bits, single use, channel, expiry | S-025 to S-031, S-041 | whoever holds a fresh code can use it |
| Automation after takeover | triggers | S-034 | a step already running finishes |
| Writing after withdrawal | triggers | **untested on actions** | |
| Forged evidence by the application | database recheck | S-022 | a compromised app can act as a person it impersonates |
| Webhook forgery and replay | Phase 8 intake, unchanged | Phase 8 | |

Not analysed: attachments, prompt injection (no model input added), operator abuse beyond existing controls. No
independent review.
