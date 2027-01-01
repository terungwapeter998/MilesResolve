# Phase 24: database

`libs/continuity/sql/001_continuity.sql`, expand and forward-only: six tables with forced row security (including `reply_contact`, the target of each reply for the send-time check), guards,
triggers on `app.agent_run`, `app.agent_step` and `app.operation`, three event types, one evidence producer.
It grants `mr_owner` `REFERENCES` on three tables. Concurrency: advisory lock per workspace for placement, handoff
state and handling epoch checked in the update. Rollback: a new migration dropping the four external triggers stops
enforcement. Applied only to throwaway clusters. The event types need no backfill.
