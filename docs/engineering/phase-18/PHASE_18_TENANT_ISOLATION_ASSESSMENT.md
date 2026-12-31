# Tenant isolation

New tables have forced row security by tenant, checked on read only by inspection. The maintenance role sees counts and queue columns, not arguments or references. The intake role is limited to the tenant of its token.

Workers take tenant ids from the database, never from a payload. Callback tenant comes from the URL and is believed only after that tenant's secret verifies the message. **Not tested.**
