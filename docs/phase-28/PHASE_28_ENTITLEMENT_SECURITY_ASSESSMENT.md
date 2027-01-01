# Entitlement security

Enforcement is on the table, so any code path that writes it is limited. Functions are `SECURITY DEFINER` with a fixed search path; `effective`, `record_usage` are revoked from public.

To verify: a workspace cannot call them directly; triggers cannot be attached elsewhere to forge usage (they are usable by any table owner); invite reactivation and connector re-commissioning paths; bulk insert of members (each row checks under the lock).

Bypasses by design: pending payment and no subscription are unlimited.
