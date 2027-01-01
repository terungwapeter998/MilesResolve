# Lifecycle

| State | Entered by |
| --- | --- |
| configuration_required | person: no credential named |
| validating | person: install, new credential or account, or check again |
| active | runner: a real list call succeeded |
| degraded | runner: five consecutive failures |
| reauthentication_required | runner: provider answered 401 or 403 |
| failed | runner: validation could not succeed |
| suspended | person |
| decommissioned | person; final; records deleted |

A person can never set active. Database trigger enforces this. `available` is the registry; authentication-pending states do not exist because no OAuth flow is implemented. Disconnect is suspend or remove.
