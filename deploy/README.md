# Running MilesResolve intake and delivery

**Not yet run: the container files have never been built.** The processes, migration runner and provisioning step are tested
directly against PostgreSQL.

1. Create `deploy/secrets/` (ignored by git) with one file each: `postgres`, `mr_app`, `mr_platform`, `mr_ingress`,
   `mr_relay`, `mr_maintenance` (random, 16+ characters), `token.key` (`openssl rand -hex 32`), `token.kid` (`k1`),
   and a directory `connections/` for webhook secrets.
2. `docker compose -f deploy/compose.yaml up --build`
3. Create the first tenant and its administrator (below), then a connection, as `mr_platform`:
   `INSERT INTO app.inbound_connection (tenant_id, channel, label, secret_ref) VALUES (:tenant, 'webhook', 'name', 'tenant/name');`
   and write its secret (32+ bytes) to `deploy/secrets/connections/tenant/name`. To rotate, keep the old one as `name.previous`.

**Behind a proxy, all senders share one address**, so the per-address limit (`MR_MAX_PER_IP_PER_MINUTE`, default 1200) becomes
a total limit: raise it there and limit per sender in the proxy.

A database that was built by the earlier test fixture: `python tools/db/migrate.py --mark <path>` for each migration it
already has, then run `migrate.py`.

## First tenant and administrator

Nothing can be signed into until this is done. Write `deploy/secrets/first-admin.json`:

    {"tenant": {"key": "acme-first-0001", "name": "Acme", "jurisdiction": "NG", "region": "ng-lagos-1"},
     "administrator": {"provider": "keycloak", "subject": "<the person's user id at the identity provider>"}}

`key` is any 8 to 128 characters that you keep for this tenant. `provider` must equal the console's `MR_OIDC_PROVIDER`.
`subject` is the `sub` the provider issues (in Keycloak, the user's ID), never an email address. Then:

    docker compose -f deploy/compose.yaml run --rm -v "$PWD/deploy/secrets/first-admin.json:/tmp/first-admin.json:ro" \
      --entrypoint sh setup -c 'export PGPASSWORD=$(cat /run/secrets/postgres) && python3 tools/db/bootstrap.py /tmp/first-admin.json'

Without containers: set `PGHOST`, `PGDATABASE`, `PGUSER=<superuser>` and `PGPASSFILE`, then
`python tools/db/bootstrap.py <file>`. It prints the tenant, principal and membership ids.

- It is one transaction, and running it again with the same file changes nothing.
- It never gives a second administrator to a tenant that has one: the administrator invites everyone else. A suspended
  tenant, a disabled person and an unlinked identity are refused.
- It needs a superuser. The membership and role are written directly, because nobody holds `membership.invite` yet and
  forced row security stops `mr_owner`. Triggers stay on; both rows are recorded in `identity.admin_change`, which names
  the database user, so record who ran it and why.
- The administrator must sign in with a second factor to change roles or memberships.
- It does not create a platform operator for the AI commands below.

## Rotate the tenant-token signing key

Both keys are accepted during the overlap, so nothing is refused while the processes are switched. Put the new key in
`deploy/secrets/next/`, with a key id that was never used:

    mkdir -p deploy/secrets/next && openssl rand -hex 32 > deploy/secrets/next/token.key && echo k2 > deploy/secrets/next/token.kid

1. Add it. It becomes `active` and the old key `verify-only`:

       docker compose -f deploy/compose.yaml run --rm -v "$PWD/deploy/secrets/next:/next:ro" --entrypoint sh setup \
         -c 'export PGPASSWORD=$(cat /run/secrets/postgres) && python3 tools/db/rotate_key.py add /next'

2. Move both files from `deploy/secrets/next/` over `deploy/secrets/token.key` and `token.kid`, set `MR_TOKEN_KID=k2`
   in `deploy/.env`, and recreate every process that signs:
   `docker compose -f deploy/compose.yaml up -d --force-recreate ingest worker` (add `console` with its profile).
   The key id and the key must change together; a mismatch refuses every request.
3. At least two minutes after the last process restarted, retire the old key, running the command of step 1 with
   `rotate_key.py retire k1`. Its tokens are refused from that moment and the id cannot be used again.

`rotate_key.py status` lists key ids and states. The tool refuses to retire the active key, or any key within two minutes
of adding the replacement. It cannot see which key the processes use, so check that all were restarted before step 3.

**Key exposed:** do steps 1 and 2 at once, then `rotate_key.py retire <old id> --compromised`, which does not wait.
Without containers, run `python tools/db/rotate_key.py` with the `PG*` variables above and point `MR_TOKEN_KEY_FILE` and
`MR_TOKEN_KID` at the new key.

## People, operators and service credentials

Administrators manage members and roles, and read security events, at `<public url>/people.html`. A person is added by
their id at the sign-in provider; they start as `invited`, and an administrator other than them activates the membership.
Changing roles or a membership's status needs a second-factor sign-in.

Operator commands run as `node apps/identity-admin/cli.ts <command>` with `PGHOST`, `PGDATABASE`,
`MR_PASSWORD_FILE_MR_IDENTITY` (and `MR_PASSWORD_FILE_MR_PLATFORM` for tenant commands). All but the two platform-role
commands also need `MR_OPERATOR_SESSION_ID` and `MR_OPERATOR_SESSION_SECRET_FILE`, a live second-factor session, as for
the AI commands below. Run without arguments, it lists the commands.

| Task | Commands |
|---|---|
| Platform roles | `find-principal <provider> <subject>`, `grant-platform-role <principal> operator\|grant_approver`, `revoke-platform-role` |
| Operator access | `request-grant <tenant> <reason> <permission>...`, `approve-grant <grant> <minutes>`, `revoke-grant`, `grants` |
| Emergency access | `break-glass <tenant> <minutes> <reason> <permission>...`, `report-unreviewed`, `review-grant <grant>` (a `grant_approver` other than the requester) |
| Compromise | `sessions <principal>`, `revoke-session`, `revoke-sessions`, `disable-principal` (final) |
| Services | `create-service`, `issue-credential <principal> <days> <label>`, `credentials`, `revoke-credential` |
| Tenants | `tenant`, `suspend-tenant`, `reactivate-tenant`, `terminate-tenant <tenant> <key> <reason>`, `finish-termination` (no data is deleted) |
| Events | `log [principal]` |

A service credential works only where `MR_SERVICE_CREDENTIALS=1` is set on the console, and only at
`POST /auth/service-token` (`authorization: Bearer <credential>`, body `{"tenantId":"<id>"}`), which answers a one-minute
tenant token without a second factor. The service must first be an active member of the tenant
(`POST /api/people/members` with `{"servicePrincipalId":"<id>"}`, then activated). To rotate, issue a second credential,
move the service to it, and revoke the first.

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
    node apps/ai-admin/cli.ts set-provider openai ACTIVE "validated by the evaluation above"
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
given, a model whose retention is known and within it. The console's AI settings page sets these, including
"Interpret each new message automatically".

Without the switch, a person with `ai.use` can ask for one message at a time: `POST /api/ai/tasks` with
`{"task":"interpret","receiptId":"<id>"}`, and read the result at `GET /api/receipts/<id>/interpretations` (`ai.read`).
The worker must have the provider's key file, as above.

### The `cited_reply` task

Drafts a reply from published knowledge. Enable it like `interpret` above, with
`modules/ai-runtime/config/cited_reply.prompt.txt` and `cited_reply.dataset.json`. Each new message is drafted only if the
administrator ticks the box on the AI settings page; a person with `ai.use` can ask for one from a customer's record.
Only passages from documents that are published, in force and marked for customers are sent to the provider.

### Providers

A provider receives nothing until it is `ACTIVE`, which needs one of its models to have passed an evaluation. To stop all
traffic to one at once, `node apps/ai-admin/cli.ts set-provider openai DISABLED "why"`; requests already sent are not recalled.
`ACTIVE` turns it back on.

### Publishing, rolling back and checking

    node apps/ai-admin/cli.ts publish bundle.json "why"          # prompts and routes together, or neither
    node apps/ai-admin/cli.ts rollback-route triage 3 "why"      # publishes version 3 again as the newest
    node apps/ai-admin/cli.ts probe openai:gpt-6-luna            # one small real request: does the adapter still fit?

`bundle.json` is `{"prompts":[{"task","version","system"}],"routes":[{"task","promptVersion","models":[...]}]}`. Both `publish`
and `set-route` refuse a model without a passed evaluation for that task and prompt.

### Spend limits and records

A workspace sets its own budget and daily request quota on the console. Across all workspaces the operator may set:

    node apps/ai-admin/cli.ts set-limit platform 500 "why"                  # dollars a month; `none` removes it
    node apps/ai-admin/cli.ts set-limit provider:openai 300 "why"
    node apps/ai-admin/cli.ts set-limit model:openai:gpt-6-luna 100 "why"
    node apps/ai-admin/cli.ts spend                                          # this month and last
    node apps/ai-admin/cli.ts health                                         # each provider over the last day
    node apps/ai-admin/cli.ts reconcile openai 2026-12 281.40 "December invoice"

Totals count from when migration `010` is applied. Limits cover workspace requests; evaluation and probe spend is recorded and
included by `reconcile`, but not limited.

### Changing a model and correcting usage

    node apps/ai-admin/cli.ts update-model openai:gpt-6-luna changes.json "why"

`changes.json` holds only what changes, with the names `add-model` uses, for example
`{"inputMicrosPerMtok":...,"outputMicrosPerMtok":...,"pricingVersion":"..."}`. A new price needs a new `pricingVersion`;
earlier attempts keep the price they were costed with.

A request with outcome `submission_unknown` is counted at its whole reservation. When the invoice or the provider's usage
report shows what it really cost, record the difference (negative if it cost less than was counted):

    node apps/ai-admin/cli.ts correct <tenant-id> <attempt-id> openai:gpt-6-luna 2026-12 -0.04 "invoice line 17" "why"

The attempt is not rewritten. Running the same reference again changes nothing. Corrections move the operator's totals
(`spend`, `reconcile` and the limits), not the workspace's own monthly budget.

### Options that are off until switched on

Two-person approval (platform). One operator switches it on; from then on publishing a prompt, a route, an agent version,
or putting a model into use or changing one in use, needs a proposal by another operator with exactly the same content.
Writing it with the ordinary command (`add-prompt`, `set-route`, `publish`, `set-state`, ...) or with `approve` is the
approval. Switching it off takes two operators as well. Disabling and revoking never do.

    node apps/ai-admin/cli.ts require-two-person on "why"
    node apps/ai-admin/cli.ts propose route triage 2 "why" openai:gpt-6-luna
    node apps/ai-admin/cli.ts propose model openai:gpt-6-luna ACTIVE "why" [changes.json]
    node apps/ai-admin/cli.ts proposals
    node apps/ai-admin/cli.ts approve <id>                 # a different operator

Streaming: `MR_AI_STREAMING=on` for the worker. Pictures and recordings, kept answers and conversation summaries: each a
workspace setting in the console. Pausing runs: an agent limit. A picture or recording also needs a model that declares
`image_input` or `audio_input` and a workspace that allows sensitive data; the worker does not yet take attachments out of
messages, so only `probe` sends one today. The streaming and attachment wire formats have not been checked against a
provider: run `MR_AI_STREAMING=on node apps/ai-admin/cli.ts probe <model> [file]` first. Summaries need the
`conversation_summary` prompt (`modules/ai-runtime/config/conversation_summary.prompt.txt`), a dataset you write, an
evaluation and a route, like any other task.

## Agent replies

"Prepare with agent" on a customer's record runs a bounded plan: read verified customer facts, search published knowledge,
then draft a reply for a person to decide. It has no tool that sends or changes anything.

Before it works, do for both `agent_plan` and `agent_compose` what the sections above do for other tasks: add the prompt
(`modules/ai-runtime/config/<task>.prompt.txt`), evaluate with `<task>.dataset.json` (real, billed requests), and set a route.
The person asking needs `ai.use`, and `customer.read` or `knowledge.read` for the tools the plan chooses
(`case.history.read` needs `customer.read` too).

To switch a tool off at once, for every workspace (`on` restores it):

    node apps/ai-admin/cli.ts set-tool knowledge.search off "why"

The tools are `customer.context.read`, `case.history.read`, `knowledge.search` and `reply.propose`.

### Agent definitions and limits

    node apps/ai-admin/cli.ts add-agent-version support_reply 3 60000 "why" knowledge.search reply.propose
    node apps/ai-admin/cli.ts set-agent support_reply 3 ACTIVE "why"      # DISABLED stops every new run
    node apps/ai-admin/cli.ts retire-tool customer.context.read "why"     # cannot be undone

A run keeps the version it started under. Each workspace can switch agents or single tools off and set how many runs may go
at once and per hour, under AI in the console. Runs that end without a draft are listed there under "Handed to a person",
including runs refused because agents were off, busy or over the hourly limit. A handoff has a due time only if the workspace
has set one (`handoffDueMinutes`); the console has no control for that or for assignment yet.

## Sending approved replies

Off by default at three places; all must be turned on.

1. Put each destination's signing secret (32+ bytes) in `deploy/secrets/actions/<tenant>/<name>` and set
   `MR_ACTION_SECRETS_DIR=/srv/action-secrets` for the worker.
2. As a platform operator:
   `ai-admin set-endpoint <tenant id> <connection id> https://help.example.com/replies <tenant>/<name> ACTIVE "why"` and
   `ai-admin set-action reply.send ACTIVE "why"`.
3. A workspace administrator saves sending rules on the console's Sending page.

One person asks for a send, a different person holding `action.approve` approves it, and the worker posts it once, signed like
inbound webhooks (`x-mr-message-id` is the action id: the receiver should refuse a repeat). A send with an unknown outcome is
never repeated; someone checks the receiving system and records what happened. Stop all sending:
`ai-admin set-action reply.send DISABLED "why"`.


## Operator: stopped work, legal holds and erasure

Needs the same `MR_OPERATOR_*` variables and `mr_platform` password as the AI commands.

    node apps/operator/cli.ts parked [tenant]
    node apps/operator/cli.ts redrive <tenant> <consumer> <event> "why, at least 20 characters"   # or: skip
    node apps/operator/cli.ts backfill <tenant> <consumer> 2026-12-01 "why, at least 20 characters"
    node apps/operator/cli.ts hold <tenant> <receipt> "why, at least 20 characters"
    node apps/operator/cli.ts holds <tenant>
    node apps/operator/cli.ts release <tenant> <hold>
    node apps/operator/cli.ts erase <tenant> <receipt> "why, at least 20 characters"

`backfill` gives a consumer the earlier events it subscribes to and never received; a delivery that exists is not repeated.
The console's Connections page lets a tenant administrator create connections; its secret file must still be placed by you.

## Further actions and workflows

Off by default. An action type is used only when all of these are true: an operator enabled the type, set the workspace's
endpoint, the workspace saved a rule (console, Actions), and the worker has `MR_ACTION_SECRETS_DIR`.

    ai-admin set-operation refund.request ACTIVE "why"
    ai-admin set-operation-endpoint <tenant id> refund.request https://billing.example.com/requests <tenant>/<name> once 1 ACTIVE "why"
    ai-admin set-workflows ACTIVE "why"

Say `idempotent` (with up to 10 attempts) only when the receiver acts once per `idempotency-key` header. The request body is
`{"id","type","arguments"}`, signed like inbound webhooks. Stop: set the type, or workflows, `DISABLED`.

## Retention (off until set)

Per class, across all workspaces, by a platform operator (same `MR_OPERATOR_*` variables as above):

    node apps/operator/cli.ts set-retention <class> <days|off> "why, at least 20 characters"
    node apps/operator/cli.ts retention

| Class | Removed once older than the period |
|---|---|
| `ai_content` | the words of model proposals, interpretations and corrections are emptied; a draft with a send still open is kept |
| `audit` | security events, identity log and admin changes, records of who read customer data or searched knowledge |
| `events` | events whose deliveries have all finished, with those deliveries |
| `sessions` | sign-in sessions, counted from the latest they could have been valid |
| `idempotency` | finished idempotency records |

No period is chosen for you. A message on legal hold keeps its model output; a workspace with any hold keeps its audit records
and events. The AI ledger (`app.ai_event`, a hash chain) and AI cost records are never removed. Customer records and message
content have their own periods, set on the console. Purged rows are gone, but remain in earlier backups.

## Knowledge languages

On the Knowledge page, someone with `knowledge.publish` may choose up to five of PostgreSQL's built-in languages. Search then also
matches other forms of a word. With none chosen, words match as written.

## Identity provider and TLS (optional)

Not yet run. Create in `deploy/secrets/`: `keycloak_db` and `keycloak_admin` (random), `oidc_client` (`openssl rand -hex 32`), and
`tls/fullchain.pem` with `tls/privkey.pem` covering your three host names. Set in `deploy/.env`: `MR_CONSOLE_HOST`,
`MR_IDP_HOST`, `MR_INGEST_HOST`, `MR_IDP_ADMIN_USER`, `MR_TRUST_PROXY=1`, `MR_PUBLIC_URL=https://<console host>`,
`MR_OIDC_PROVIDER=keycloak`, `MR_OIDC_CLIENT_ID=milesresolve-web`, `MR_OIDC_ISSUER=https://<idp host>/realms/milesresolve`, and
the authorization, token and JWKS URLs under `<issuer>/protocol/openid-connect/` (`auth`, `token`, `certs`). Then:

    python3 deploy/idp/render_realm.py https://<console host>
    docker compose -f deploy/compose.yaml --profile console --profile idp --profile tls up -d --build

The realm has no users: add them in the administration console at `http://127.0.0.1:8180` (the proxy does not expose it), then
link the first one with `bootstrap.py`. The images are named by tag, not digest: pin them with `MR_KEYCLOAK_IMAGE` and
`MR_PROXY_IMAGE` once you have checked a digest.

## Backup and restore

    deploy/backup.sh <directory>                         # MR_BACKUP_KEEP_DAYS removes older ones, only when set
    deploy/restore.sh <backup directory> --replace-database

Set `MR_BACKUP_AGE_RECIPIENT` to an age public key and the files are encrypted; restore then needs the private key file in
`MR_BACKUP_AGE_IDENTITY`. Without a recipient the script refuses unless `MR_BACKUP_UNENCRYPTED=1`. Backups do not include
`deploy/secrets/`. Practise a restore on a spare host before relying on them.

## Operating and recovering (Phase 27)

- **Before the first start**, and once on an existing deployment: `deploy/certs.sh`. The database accepts TLS connections
  only; the certificate lasts 397 days and `ca.key` should be moved off the host.
- **Alerts**: put the destination in `deploy/secrets/alert_webhook_url` and a dead-man's-switch address in
  `deploy/secrets/watchdog_url` (one URL per file, readable by the container), then add `--profile monitoring`.
- **Schedule**: units in `deploy/schedule/` run the backup daily and the journal export every 15 minutes. Set in
  `/etc/milesresolve/backup.env`: `MR_BACKUP_AGE_RECIPIENT`, `MR_BACKUP_SIGNING_KEY` (an SSH key used for nothing else),
  `MR_BACKUP_COPY_TO` and `MR_JOURNAL_COPY_TO` (rsync destinations on another machine). Restore checks the signature when
  `MR_BACKUP_ALLOWED_SIGNERS` names a file with the line `backup <public key>`.
- While a recovery hold stands the console refuses everyone; start it with `MR_CONSOLE_DURING_HOLD=1` to revoke access.

- A restore leaves a **recovery hold**: the worker sends and deletes nothing. Reconcile, then `operator recovery-release
  <id> <what was reconciled>`. `operator recovery-status` shows it.
- Record what was actually run: `operator recovery-record <backup|restore_drill|restore|chaos|load> <passed|failed>
  <started> <finished> <restore point or -> <reference>`. The backup and restore alerts read these records.
- Incidents: `operator incident-open|incident-note|incident-state|action-add|action-done`.
- After a deployment: `node tools/reliability/smoke.ts http://127.0.0.1:9090 --intake http://127.0.0.1:8080/` (admin ports
  are not published by the compose file; run it inside the network or publish them on loopback).
- Load: `node tools/reliability/load.ts baseline http://127.0.0.1:8080/`. Faults, on a test deployment only:
  `MR_CHAOS_NOT_PRODUCTION=yes node tools/reliability/chaos.ts CX-01`.
- Set `MR_ENVIRONMENT` and `MR_VERSION` so that log lines say where they came from.
- Alerts are in `alerts.yml`, a dashboard in `dashboards/`. No Prometheus, Alertmanager or Grafana is run by this
  deployment, so nobody is paged until you connect them.
- An unhealthy container is reported but not restarted by Docker: watch the alert.

## Releases and branch protection

A `v<major>.<minor>.<patch>` tag on a commit of `main` builds an archive, SBOM, checksums and an unsigned provenance record
(`.github/workflows/release.yml`; the signed attestation step needs a commit SHA you pin). `tools/github/protect-main.sh
<owner/repo>` shows the branch protection it would set, and sets it with `--apply`.

## Trying every model

`tools/ai/evaluate-all.sh modules/ai-runtime/config/models.example.json <prompt version> [--register]` probes and evaluates each
model that has a key file, on every task. Real, billed requests; it activates nothing.

## Evaluation and quality monitoring

Grant `evaluation_author`, `evaluation_lead` or `evaluation_reviewer` in the evaluation workspace. Datasets are registered and
runs started with `apps/eval-admin/cli.ts`; labelling, results, gate decisions and quality are in the console.

- Monitoring judges and samples nothing until a workspace sets it on the Quality screen.
- `set-retention evaluation <days|off>` removes old evaluation content; off until set. A dataset's own `retentionDays`
  applies regardless.
- Held-out datasets are kept outside the repository, or in `private-datasets/`.
- To let a gate decision count for publication: `eval-admin trust-workspace yes "<reason>"`, then
  `eval-admin publish-evidence <gate-decision-id>`, then publish with `ai-admin` as usual.

## Configuration platform (Phase 23)

Nothing to switch on: the screen is under **Configuration** in the console once `libs/configuration/sql/001_configuration.sql`
is applied. Who can do what:

- `config_author` writes, checks, simulates and submits drafts.
- `config_publisher` promotes and publishes, and also needs the right over the thing published: `policy.manage` for
  workflows (today only `tenant_admin`), `support.configure` for service levels, `decision_policy.author` for policy
  parameters.
- `authorization_approver` approves a production publication under **Authorization**. Critical versions need two.
- To stop all publication, remove `config.publish` from the roles. To stop one workflow, **Suspend** it.

## Decision policies (Phase 15)

A decision says what policy finds; it permits nothing, and no approval or execution rule reads it. Nothing is decided until
a policy is published.

- Grant `policy_author` and `policy_approver` to different people. The approver and publisher cannot be the author.
- Workspace policies, through the console API under `/api/policies`: create a draft, `validate`, `test`, `submit`, `approve`,
  `publish` (now or from `effectiveFrom`). `suspend` stops one at once; decisions then read POLICY_UNAVAILABLE. Someone else
  lifts a suspension. To roll back, create a new draft from the older document.
- Platform policies: `operator platform-policy-draft <file> <reason>` by one operator, then
  `operator platform-policy <key> <version> approve <reason>` and `... publish <reason>` by someone else.
- The console has Policies and Decisions screens.
- `set-retention decisions <days|off> <reason>` removes old decisions; off until set.
- Ask with `POST /api/decisions`. `/api/decisions/<id>/replay` compares it with today's policies.
- The files in `modules/policy/config/` are synthetic examples. Replace every threshold before any use.
- Each policy document fits in 32,000 characters.

## Conversations across channels (Phase 24)

- Uses the Support roles: `support.read` to look, `support.work` to take over, offer a code and record preferences,
  `support.manage` to release another person's takeover.
- The worker places arriving messages after one minute. The console has a Continuity screen.
- Replies are refused after a recorded withdrawal, and while someone else holds the conversation.
- Figures: `mr_continuity_waiting`, `_waiting_oldest_seconds`, `_held_by_people`, `_doubtful_last_day`.
- Web chat: add a "Web chat" connection, then invite from a conversation. Give the customer
  `https://<your intake name>/chat#…`. The link works once (1 hour from the console), the session ends after 30 minutes
  away or 8 hours. Whoever holds an unused link can use it. Staff words are removed after 30 days; customer messages
  follow the connection's retention. A chat is answered in the chat, not by a sent reply.
- SMS, voice and social: add a connection of that kind. Your gateway posts to the webhook intake, signed as a webhook, with
  `{"sender": {"phone" or "id": …}, "text": …}`; for voice, `text` is the call transcript. Replies go to the
  `support.message_send` endpoint; the gateway picks the channel from `inReplyTo`.
- Delivery reports: POST `/receipts/v1/<connection id>`, signed the same way, `{"operationId": <idempotency key>,
  "status": "delivered"|"read"|"failed"}`.
- Fallback: ask for both replies, mark the second "send only if another fails", then have both approved. It is released
  only on a definite failure, never on an unknown outcome, and expires with its approval.
- Chat files: set `MR_SCAN_COMMAND` on the worker (for example `clamdscan -`). Without a scanner no file can be opened.
- Translation: add a `translate` prompt (`modules/ai-runtime/config/translate.prompt.txt`) and route as for other tasks,
  after evaluating the model for it. A translation is never sent by itself.

## Measures (Phase 25)
- Off until a person with `analytics.manage` turns it on for their workspace (Measures screen). Turning it off stops the
  rebuilding; the facts stay until they age out (400 days).
- The worker rebuilds every ten minutes; the first pass reads 400 days, later passes 35 days plus anything changed.
- A source that fails keeps its last figures, marked old. Facts hold no message text, names or customer identifiers and can
  be deleted and rebuilt.
