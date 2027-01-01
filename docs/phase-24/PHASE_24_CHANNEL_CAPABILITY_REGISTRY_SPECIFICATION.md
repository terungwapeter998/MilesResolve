# Phase 24: channel capabilities (version 1)

Declared in `modules/continuity/domain/channels.ts`.

| Channel | Arrives | Replies | Delivery / read | Attachments |
|---|---|---|---|---|
| webhook, email, sms, social | signed post (gateway) | Phase 18 action, unverified | by signed report, unverified | no |
| voice | signed call transcript; no live audio | same | delivery only | no |
| webchat | invited session | written in the chat | fetched / shown | customer to staff, scanned |

Unsupported everywhere: message edits and deletion, templates, identity evidence, live voice. No provider-specific
adapter exists; nothing is verified against a real provider. It is a declaration: nothing registers against it.
