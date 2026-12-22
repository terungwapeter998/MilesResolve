"""Migrations after the Phase 6 baseline, in order. Suites that test earlier rules apply these too, so a later migration
cannot change behaviour those suites claim to check without them noticing. MR_MIGRATION_PHASE7_* substitute broken copies."""
import os
from pathlib import Path

LIBS = Path(__file__).resolve().parents[3] / "libs"


def _file(env, *parts):
    return os.environ.get(f"MR_MIGRATION_PHASE7_{env}") or LIBS.joinpath(*parts)


LATER = [
    _file("TENANCY", "tenant-context", "sql", "003_registry_history_integrity.sql"),
    _file("IDENTITY", "identity", "sql", "004_integrity_and_concurrency.sql"),
    _file("ADMINS", "identity", "sql", "005_tenant_keeps_administrator.sql"),
    _file("IDEMPOTENCY", "idempotency", "sql", "001_idempotency_record.sql"),
    _file("EVENTS", "events", "sql", "001_event_delivery.sql"),  # MR_MIGRATION_PHASE7_EVENTS substitutes a broken copy
    _file("INTERACTION", "interaction", "sql", "001_inbound_webhook.sql"),
]
