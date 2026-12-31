# Data model

Migration `libs/authorization/sql/001_authorization_control.sql`, one transaction, additive.

| Table | Holds | Changes allowed |
| --- | --- | --- |
| ai.authz_operation | registry | none (migration only) |
| app.authz_rule | workspace rules | insert only |
| app.authz_decision | decisions | insert only |
| app.authz_request | approval requests | state and claim |
| app.authz_vote | votes | insert only |
| app.authz_grant | grants | use or revoke, once |

It also adds a trigger on `app.operation` and four permissions. It was **not applied** to any database.
