# Credentials

Secrets are files mounted by an operator; the database, API, screens and logs carry only file names. The file is read at each call; `<file>.previous` is accepted for webhook verification during rotation (the current file is used for calls). Removing an installation does not delete the file: the operator must.

**Not implemented:** OAuth flows, token refresh, expiry monitoring, revocation at the provider, self-service entry of credentials. Zendesk and Shopify tokens are obtained outside the platform.
