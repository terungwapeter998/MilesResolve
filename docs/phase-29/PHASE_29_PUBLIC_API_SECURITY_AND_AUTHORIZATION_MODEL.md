# API authentication and authorization

- A client is a service principal, member of one workspace, holding `api_case_reader` or `api_case_writer`. The database decides permissions as for anyone; scope is also checked in the process.
- Key: 256 random bits, shown once, SHA-256 stored, 1–366 days (90 from the console), two live at most for rotation, revocation immediate.
- Creating needs `developer.manage` with a second factor, and the creator must hold what the key will hold.
- The workspace comes from the key; no request field names one.

Not built: OAuth, OpenID, PKCE, mTLS, IP allowlists, per-endpoint limits, concurrency limits per client, anomaly detection, compromise alerts.

Risk: the API process holds the token signing key and both database logins, like the console. A compromise of it is a compromise of every workspace in the cell.
