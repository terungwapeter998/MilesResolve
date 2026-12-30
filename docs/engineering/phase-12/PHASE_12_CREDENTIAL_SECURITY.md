# Phase 12 — Credentials

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

One key per provider in a mounted file, outside source and database, read by the worker for each request. Replacing the file
rotates it; removing it fails requests as authentication, which is not retried. Keys are not logged; errors carry categories only.
Evaluation and probe read the key on the operator's machine.
Open: file permissions and secret storage in deployment; no expiry tracking; no per-tenant keys; the key is in process memory.
