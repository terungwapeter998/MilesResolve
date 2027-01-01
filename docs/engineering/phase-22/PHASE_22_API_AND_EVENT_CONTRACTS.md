# API and events

Console (`apps/console/integration-routes.ts`): `GET/POST /api/integrations`; `GET/POST /api/integrations/:id`; `POST :id/validate|suspend|decommission|sync|mappings`; `POST :id/mappings/:version`; `POST /api/integrations/syncs/:id/cancel`. Reads need `integration.read`, writes `integration.manage` with second factor.

Intake: `POST /ingest/v1/providers/:id` → 202, 200 duplicate, 401, 413, 429, 503.

Event: `integration.record_changed.v1` {installationId, connector, externalId, change}. No consumer yet.
