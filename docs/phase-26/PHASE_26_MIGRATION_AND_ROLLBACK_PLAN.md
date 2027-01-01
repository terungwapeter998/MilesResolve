# Phase 26: migration and rollback

`libs/governance/sql/001_governance.sql`, after all earlier migrations, as a superuser, in one transaction. Adds 4
permissions and 12 tables.

It also changes existing behaviour:
- replaces `retention.held` and `app.purge_expired_content`;
- renames `identity_resolution.expired` to `expired_by_age` and adds a wrapper;
- adds triggers to `content_erasure`, `customer_erasure`, `ai_proposal`, `interpretation`, `interpretation_correction`,
  `ai_attempt`, `integration_installation` and `operation`;
- adds read grants and policies on `interaction_customer` and `customer_entity`.

Nothing is deleted or rewritten. Risk is high because of the replaced functions: rehearse on a copy and compare purge and
expiry results with no holds.

Rollback is forward-only: lift restrictions, release holds, turn enforcement off; if needed drop the triggers and restore the
three earlier function definitions. Take a backup first. Never applied anywhere.
