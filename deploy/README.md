# Running MilesResolve intake and delivery

**Not yet run: the container files have never been built.** The processes, migration runner and provisioning step are tested
directly against PostgreSQL.

1. Create `deploy/secrets/` (ignored by git) with one file each: `postgres`, `mr_app`, `mr_platform`, `mr_ingress`,
   `mr_relay`, `mr_maintenance` (random, 16+ characters), `token.key` (`openssl rand -hex 32`), `token.kid` (`k1`),
   and a directory `connections/` for webhook secrets.
2. `docker compose -f deploy/compose.yaml up --build`
3. Create a tenant and activate it (Phase 5), then a connection, as `mr_platform`:
   `INSERT INTO app.inbound_connection (tenant_id, channel, label, secret_ref) VALUES (:tenant, 'webhook', 'name', 'tenant/name');`
   and write its secret (32+ bytes) to `deploy/secrets/connections/tenant/name`. To rotate, keep the old one as `name.previous`.

**Behind a proxy, all senders share one address**, so the per-address limit (`MR_MAX_PER_IP_PER_MINUTE`, default 1200) becomes
a total limit: raise it there and limit per sender in the proxy.

A database that was built by the earlier test fixture: `python tools/db/migrate.py --mark <path>` for each migration it
already has, then run `migrate.py`.

## Console (customer review and context)

Also create `deploy/secrets/mr_identity` (the role's password; the setup step now needs it) and, to run the console,
`deploy/secrets/oidc_client` (the client secret). Set `MR_PUBLIC_URL`, `MR_OIDC_PROVIDER`, `MR_OIDC_ISSUER`,
`MR_OIDC_CLIENT_ID`, `MR_OIDC_AUTHORIZATION_URL`, `MR_OIDC_TOKEN_URL` and `MR_OIDC_JWKS_URL`, register
`<public url>/auth/callback` with the provider, then start with `--profile console`. `MR_OIDC_MFA_ACR` (default `2`) is the
level asked for at sign-in; merge, erase and sensitive reads need it. A user must already have a linked identity and an
active membership with a role. Put TLS in front of anything but localhost.
Behind a TLS proxy that appends the caller to `X-Forwarded-For`, set `MR_TRUST_PROXY=1`; otherwise all users share
one sign-in rate limit. Never set it when the console is reached directly.

## AI assistance (off by default)

The setup step now also needs `deploy/secrets/mr_content`. To use a provider, put its API key in a file under
`deploy/secrets/ai/` and set `MR_AI_OPENAI_KEY_FILE`, `MR_AI_ANTHROPIC_KEY_FILE` or `MR_AI_GEMINI_KEY_FILE` to its path
inside the worker (`/srv/ai-keys/<file>`). Nothing is sent until an operator has registered, evaluated and activated a
model (`apps/ai-admin/cli.ts`) and a tenant administrator has turned AI on with a budget.

Operator commands need `MR_OPERATOR_ID`, `MR_OPERATOR_SESSION_ID` and `MR_OPERATOR_SESSION_SECRET_FILE` (a live
second-factor session), plus the usual `PGHOST`, `PGDATABASE` and the `mr_platform` password file:

    node apps/ai-admin/cli.ts add-model modules/ai-runtime/config/models.example.json
    node apps/ai-admin/cli.ts add-prompt triage 1 modules/ai-runtime/config/triage.prompt.txt
    node apps/ai-admin/cli.ts evaluate openai:gpt-6-luna triage 1 modules/ai-runtime/config/triage.dataset.json
    node apps/ai-admin/cli.ts set-state openai:gpt-6-luna APPROVED "passed triage evaluation"
    node apps/ai-admin/cli.ts set-state openai:gpt-6-luna ACTIVE "first production model"
    node apps/ai-admin/cli.ts set-route triage 1 "initial routing" openai:gpt-6-luna anthropic:claude-haiku-5-5
    node apps/ai-admin/cli.ts show

Check prices, retention terms and model IDs against your own contracts before registering: the example file says what
was published on 2026-12-22 and leaves unknown values empty.

### The `interpret` task

A route, a passed evaluation and a tenant setting are needed for `interpret` in its own right; enabling triage does not
enable it. After `add-model` (skip `set-state` for a model that is already `ACTIVE`):

    node apps/ai-admin/cli.ts add-prompt interpret 1 modules/ai-runtime/config/interpret.prompt.txt
    node apps/ai-admin/cli.ts evaluate openai:gpt-6-luna interpret 1 modules/ai-runtime/config/interpret.dataset.json
    node apps/ai-admin/cli.ts set-state openai:gpt-6-luna APPROVED "passed interpret evaluation"
    node apps/ai-admin/cli.ts set-state openai:gpt-6-luna ACTIVE "first production model"
    node apps/ai-admin/cli.ts set-route interpret 1 "initial routing" openai:gpt-6-luna
    node apps/ai-admin/cli.ts show

`evaluate` sends real, billed requests: it needs `MR_AI_<PROVIDER>_KEY_FILE` for the model's provider, and must run in a
git checkout (it records the commit). It exits with status 2 when the model does not pass. A model is used for a task only
if its latest evaluation for that task and prompt version passed, so repeat it for a new prompt version and for each
further model in the route.

Then the tenant policy, set by a tenant administrator signed in with a second factor. The model must satisfy it: AI
enabled, its provider listed, a monthly and a per-request budget that cover the request, and, if a longest retention is
given, a model whose retention is known and within it. The console page sets these but has **no control for automatic
interpretation**. To turn it on, send the whole policy to the console with that administrator's access token:

    curl -X POST "$MR_PUBLIC_URL/api/ai/policy" -H "authorization: Bearer $TOKEN" -H "content-type: application/json" \
      -d '{"enabled":true,"automaticTriage":false,"automaticInterpretation":true,"providers":["openai"],
           "maxClassification":"personal","maxRetentionDays":30,"monthlyBudgetMicros":10000000,"maxRequestMicros":100000}'

Amounts are millionths of a US dollar. Saving the policy from the console page leaves automatic interpretation as it was.
Without the switch, a person with `ai.use` can ask for one message at a time: `POST /api/ai/tasks` with
`{"task":"interpret","receiptId":"<id>"}`, and read the result at `GET /api/receipts/<id>/interpretations` (`ai.read`).
The worker must have the provider's key file, as above.
