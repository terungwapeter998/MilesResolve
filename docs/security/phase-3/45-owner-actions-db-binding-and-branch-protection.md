# Owner actions: workstation database binding and main-branch protection

| Field | Value |
|---|---|
| Document ID | P3-D45 |
| Status | PROPOSED — commands not executed by the agent |
| Created | 2026-12-20 |
| Closes (when done) | SEC-F01 (branch protection), workstation database exposure (31, 40) |

## 1. Workstation PostgreSQL listens on all interfaces

OBSERVED 2026-12-20: `netstat -ano` shows `0.0.0.0:5432` and `[::]:5432` LISTENING, PID 6840 (`postgres.exe`, service `postgresql-x64-16`, Running). `C:\Program Files\PostgreSQL\16\data\postgresql.conf` line 60: `listen_addresses = '*'`.

OBSERVED: `pg_hba.conf` already admits only `127.0.0.1/32` and `::1/128` (scram-sha-256) plus local. A remote host can open the TCP port but should be refused at authentication. Exposure is therefore a network-reachability problem, not an open login. This was not tested from another host.

**Fix (run in an elevated PowerShell; changes the live service, so do it when you can restart it):**

1. Edit `C:\Program Files\PostgreSQL\16\data\postgresql.conf`, line 60, to: `listen_addresses = 'localhost'`
2. Leave `pg_hba.conf` as is. No change is needed.
3. Restart: `Restart-Service postgresql-x64-16`

If the database also runs in Docker Compose (none is in this repository), bind it with `ports: ["127.0.0.1:5432:5432"]`.

**Verify (expect no `0.0.0.0` or `[::]` line; only `127.0.0.1:5432` and/or `[::1]:5432`):**

    netstat -ano | findstr ":5432" | findstr LISTENING

Then confirm local access still works: `psql -h 127.0.0.1 -U postgres -c "select 1"`.

The isolation suite does not depend on this service. It starts its own throwaway cluster bound to `127.0.0.1` (`run_rls_tests.py`, `listen_addresses=127.0.0.1`).

## 2. Protecting `main`

`gh auth status` reported: not logged in. The agent cannot read or change repository settings (SEC-F01 remains unreadable). Remote: `https://github.com/terungwapeter998/milesresolve.git`.

Status-check names are the job names in `.github/workflows/security.yml`: `secrets` and `tenant-isolation`. A check can be required only after it has run once, so push a branch and let CI run before step 3.

    gh auth login
    gh repo view terungwapeter998/milesresolve --json visibility,defaultBranchRef

Rulesets are available on private repositories only on paid plans; classic branch protection works on both public and, for a paid plan, private ones. If the API returns a plan error, use the UI path below or make the repository public after checking `scan_secrets.py` output (41).

    gh api -X PUT repos/terungwapeter998/milesresolve/branches/main/protection --input - <<'JSON'
    {
      "required_status_checks": { "strict": true, "contexts": ["secrets", "tenant-isolation"] },
      "enforce_admins": true,
      "required_pull_request_reviews": { "required_approving_review_count": 1, "dismiss_stale_reviews": true },
      "restrictions": null,
      "allow_force_pushes": false,
      "allow_deletions": false,
      "required_linear_history": true,
      "required_conversation_resolution": true
    }
    JSON

Caveat: with one account, `required_approving_review_count: 1` and `enforce_admins: true` block you from merging your own pull request. That is the single-administrator problem (SEC-F06). Either add the second person first, or set the count to 0 and `enforce_admins` to false, and record that as a risk acceptance (38). Do not claim review protection while it is waived.

UI path: Settings → Branches → Add branch ruleset/protection rule for `main` → require a pull request (1 approval), require status checks `secrets` and `tenant-isolation` (up to date), block force pushes, restrict deletions, include administrators.

Verify: `gh api repos/terungwapeter998/milesresolve/branches/main/protection` shows the settings; `git push --force origin main` is rejected.
