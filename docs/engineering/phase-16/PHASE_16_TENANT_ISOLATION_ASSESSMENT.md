# Tenant isolation

All five workspace tables have forced row-level security on the signed token's workspace. Composite foreign keys keep requests, votes and grants in their decision's workspace. The monitoring login sees only outcomes, states and times.

Assessed by reading. **No cross-tenant test was run.**
