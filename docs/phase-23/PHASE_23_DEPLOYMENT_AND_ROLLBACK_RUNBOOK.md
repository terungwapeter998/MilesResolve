# Phase 23: deployment and rollback

## Before
Finish the unrun checks in the test execution report. Take a backup (`deploy/backup.sh`).

## Deploy
1. Apply migrations in `db/manifest.txt` order; Phase 23 is `libs/configuration/sql/001_configuration.sql`.
2. Deploy console and worker together.
3. Assign `config_author`, `config_publisher`, `authorization_approver` to different people.

## Check
The Configuration screen lists templates; a draft validates; the two gauges appear.

## Roll back
- A published configuration: roll back or suspend on the screen.
- The feature: remove `config.author` and `config.publish` from roles. Deploy the previous console and worker.
- The schema is forward-only. The workflow name guard stays and keeps managed names from direct definition; dropping
  trigger `zz_managed` on `app.workflow_definition` lifts it, a change that needs a new reviewed migration.
