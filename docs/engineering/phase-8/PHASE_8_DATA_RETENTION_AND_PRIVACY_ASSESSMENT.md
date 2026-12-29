# Retention and privacy

Status: written by the development agent for this phase; not independently reviewed.

- **Stored:** the original request body (may hold personal data) in `app.inbound_receipt.body`; its SHA-256 digest; identifiers and times. Events and deliveries hold no content.
- **Access:** no runtime role can read the body.
- **Retention:** per connection, `retention_days`, default **90**, chosen by the developer and **awaiting owner approval**. The worker erases expired content and records each erasure. The record, digest and identifiers remain.
- **Erasure on request:** `app.erase_content`, signed-in operator, reason recorded.
- **Enforced on the table:** content cannot be removed without an erasure record; an expiry record needs the period to have passed; the platform login can lengthen retention but not shorten it.
- **Legal hold:** `app.content_hold` stops both, until released; who placed and released it is kept.
- **Not covered:** finding every receipt of one person (no identity resolution yet); retention for the records themselves, events and logs; encryption of the column; backups, which keep erased content until they expire; the digest of a short message can be matched against a guess.
