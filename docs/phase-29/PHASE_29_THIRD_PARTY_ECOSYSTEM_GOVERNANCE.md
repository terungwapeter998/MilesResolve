# Marketplace and OAuth (written, never run)

- A workspace registers an app (redirect addresses, scopes, secret), submits it; an operator other than its author lists, rejects or suspends it. What was reviewed cannot be edited.
- Install: the app sends an administrator to `https://<console>/?authorize=<app>&redirect_uri=&scope=&state=&code_challenge=`. Consent needs developer.manage with a second factor and cannot exceed the person's own rights.
- `POST /oauth/token` (client secret and PKCE S256): access 15 minutes, refresh 30 days, rotating. A reused code or refresh token ends the grant. `POST /oauth/revoke`.
- An installation is an API client, so limits, logs and revocation apply. Suspension ends every token.

Limits: a marketplace per region; scopes are cases read and write only; a person not yet signed in must follow the app's link again after signing in; no publisher verification, manifests beyond scopes, app updates, usage billing or OpenID Connect.
