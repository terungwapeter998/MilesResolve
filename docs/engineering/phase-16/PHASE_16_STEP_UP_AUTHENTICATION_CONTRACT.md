# Step-up

What exists: the signed token carries `mfa` when the session used a second factor. High and critical operations, and approvals, require it.

**Not built:** a challenge for a particular operation, a limit on how long ago the person authenticated, and device assurance. A second factor given at sign-in therefore satisfies step-up for the life of the session.

Closing this needs Phase 6 to re-authenticate on demand and put the time in the token.
