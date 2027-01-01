# Phase 24: runbooks

**Messages not appearing in conversations:** check the worker log for `continuity.run_failed` and its code; the
screen's "Place waiting messages" retries for one workspace.
**Wrong join:** open the conversation, read the evidence; add the message to the right conversation. History keeps
both decisions.
**Customer asks not to be contacted:** record `withdrawn` on their conversation.
**Stuck takeover:** a holder of `support.manage` releases it.
**Disable:** deploy the previous console and worker; to lift enforcement drop the four triggers in a new migration.
