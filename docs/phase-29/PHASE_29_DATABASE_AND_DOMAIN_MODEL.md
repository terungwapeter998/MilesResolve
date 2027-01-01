# Data model

`libs/regions/sql/001_regions.sql`: `platform.region`, `residency_profile`, `deployment_region`, `tenant_region`; replaces `app_verify.verify_active_tenant`; `app.residency()`; trigger on `app.ai_attempt`.

`libs/developer/sql/001_developer.sql`: `app.api_client`, `api_window`, `api_request`, `webhook_endpoint`, `webhook_delivery`, `platform.public_event`; functions to create, rotate, revoke, authenticate and admit; fan-out trigger on `app.event`; permissions `developer.read|manage`.

Limits: 20 clients and 10 addresses per workspace. Neither migration has been applied to any database. Both add triggers or checks to existing paths (tenant verification, AI attempts, event insert): a fault there stops normal work.
