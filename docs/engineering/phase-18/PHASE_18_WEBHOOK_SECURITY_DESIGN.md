# Callbacks

The URL names the workspace and type only to choose the secret. Signature and time are checked in constant time before anything is stored; all failures of identity answer 401. Two secrets are accepted during rotation. Body at most 4 KiB; per-address rate and in-flight limits; one row per message id.

The intake role can read callback secret references for one tenant at a time and add callbacks; it cannot read or change actions. The worker applies a callback only to an action of the same workspace and type, and waits if the send is not yet recorded.

Residual: the holder of a callback secret can report any outcome for that destination's actions. Rate limits are per process and per address.
