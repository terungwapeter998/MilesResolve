# Phase 24: customer sessions (web chat by invitation)

| State | Entered by | Limits |
|---|---|---|
| invited | an agent (`support.work`), from a conversation | link lasts at most 24 hours, works once |
| open | the customer's page exchanging the link | 8 hours at most; 30 minutes without a request ends use |
| ended | customer or agent | final |

Expiry is not a stored state: it is checked on every use. The link is `<session id>.<secret>` in the address fragment;
the page exchanges it for a second secret and removes it from the address. Both are 144 bits, stored as SHA-256.
A reload in the same tab resumes; another device needs a new link. 20 messages a minute, 200 a session.

**Identity:** holding the link is the only proof. The customer is not authenticated, sees only what staff write into
that session, and no history. Messages join the inviting conversation (`chat_session` evidence) unless they are
linked to a different customer. Chat messages are not identity-resolved.

Not built: renewal, recovery of a lost session, multiple devices.
