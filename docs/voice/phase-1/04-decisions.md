# MR-VCE Phase 1: decision records

Each: problem; options; decision; cost; reconsider when. Validation is `run_voice_tests.py` unless said otherwise.

## ADR-1 One module, not eight
Eight logical areas, little behaviour in most. Options: eight modules; one. **One**, with files per area. Cost: boundaries
inside it are by convention. Reconsider when two areas need different dependencies or owners.

## ADR-2 Rules in the database
Options: TypeScript checks; `SECURITY DEFINER` functions with no direct writes. **Functions**, as the platform already does,
so that no host can skip admission or lifecycle. Cost: logic in SQL; each function must scope the tenant itself.

## ADR-3 Lifecycle as data
**A transition table** checked by trigger and mirrored in the module; a test compares them. Reconsider if carriers need
states this cannot express.

## ADR-4 Unknown outcomes
A lost answer, or silence, becomes `unknown`: never redialled, never failed automatically. It keeps its place in the
workspace's share for four hours, and a provider event carrying the dial key can settle it. Cost: someone must reconcile.

## ADR-5 Idempotency
Request key unique per workspace with a fingerprint; dial key is the session id; one claimant by state version. Keys are
kept with the session and never expire.

## ADR-6 Events
**Marker column as outbox**, worker publishes. Options: publish inside each write (the ingress role does not own the type);
a second outbox table. Cost: intermediate states are coalesced. Reconsider when a consumer needs every transition.

## ADR-7 Providers behind ports, failures normalised
No vendor type crosses the module's API. Speech ports are provisional until a real streaming provider is prototyped.

## ADR-8 Language qualification per facet
A provider's claim is `declared`; offering needs four `qualified` facets with evidence. Cost: nothing is offerable until
someone measures. Reconsider the four facets when evaluation exists.

## ADR-9 Settings through the configuration platform
Options: a voice settings table; a new configuration kind. **New kind**: versions, approval and rollback already exist.

## ADR-10 Enablement and capacity are the platform's
An operator enables, suspends and sets the share; a workspace cannot raise its own. Commercial entitlement limits are not
enforced for calls yet; ended sessions are metered.

## ADR-11 No recording, transcript or caller verification
Constraints forbid them until there is governed storage and a verification method (owner decisions D5, D6).

## ADR-12 Simulator first
Tests use a provider that places no call and signs with the platform's scheme. Reconsider: add contract tests against a
carrier sandbox when one is chosen (D2).
