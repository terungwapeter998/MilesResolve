# Phase 12 — Request and response

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

A caller's request is (task, message id, correlation id). The gateway supplies everything else: tenant from the token, prompt and
models from the route, content through a restricted login. Result: a proposal or interpretation, or a task outcome code.
Each task has a closed schema with maximum lengths; unknown or missing fields, wrong types, links that were not in the input,
and claims of completed actions are refused. There is no repair request: an invalid answer fails the task.
