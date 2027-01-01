# Phase 24: architecture

`modules/continuity` (domain: pure rules; infrastructure: SQL; api) imports no other module. The console exposes
`/api/continuity/*`; the worker places arriving messages after a minute, so identity resolution can go first.

Invariants are in `libs/continuity/sql/001_continuity.sql`:
- a message is in exactly one conversation, with a decision saying why;
- joining a non-empty conversation needs evidence the database rechecks;
- a conversation never changes customer;
- takeover is versioned, and blocks automation;
- a code is single-use, channel-bound and expires.

Limit of that: `human_confirmed` is a person's judgement, and the database accepts it for any two messages that are
not linked to different customers.
