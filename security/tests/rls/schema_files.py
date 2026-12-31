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
    LIBS / "interaction" / "sql" / "002_sender_assertion.sql",
    _file("CUSTOMER", "customer", "sql", "001_customer_identity.sql"),  # MR_MIGRATION_PHASE7_CUSTOMER substitutes a broken copy
    LIBS / "customer" / "sql" / "002_merge_and_erasure_gaps.sql",
    LIBS / "interaction" / "sql" / "003_erased_customer_content.sql",
    LIBS / "interaction" / "sql" / "004_content_reader.sql",
    LIBS / "interaction" / "sql" / "005_hold_race.sql",
    _file("AI", "ai-runtime", "sql", "001_ai_runtime.sql"),
    LIBS / "ai-runtime" / "sql" / "002_interpret_task.sql",
    LIBS / "ai-runtime" / "sql" / "003_erasure_race.sql",
    LIBS / "interpretation" / "sql" / "001_interpretation.sql",
    LIBS / "knowledge" / "sql" / "001_knowledge.sql",
    LIBS / "knowledge" / "sql" / "002_category.sql",
    LIBS / "ai-runtime" / "sql" / "004_cited_reply.sql",
    LIBS / "ai-runtime" / "sql" / "005_attempt_price.sql",
    LIBS / "ai-runtime" / "sql" / "006_provider_registry.sql",
    LIBS / "ai-runtime" / "sql" / "007_context_limit.sql",
    LIBS / "ai-runtime" / "sql" / "008_state_transitions.sql",
    LIBS / "ai-runtime" / "sql" / "009_quota_spend_capability.sql",
    LIBS / "ai-runtime" / "sql" / "010_spend_limits_cancel.sql",
    LIBS / "agent-runtime" / "sql" / "001_agent_runtime.sql",
    LIBS / "agent-runtime" / "sql" / "002_agent_governance.sql",
    LIBS / "agent-runtime" / "sql" / "003_case_history.sql",
    LIBS / "policy" / "sql" / "001_policy.sql",
    LIBS / "execution" / "sql" / "001_execution.sql",
    LIBS / "approval" / "sql" / "001_approval.sql",
    LIBS / "interpretation" / "sql" / "002_correction_metrics.sql",
    LIBS / "knowledge" / "sql" / "003_review_and_metrics.sql",
    LIBS / "events" / "sql" / "002_backfill.sql",
    LIBS / "interaction" / "sql" / "006_console_access.sql",
    LIBS / "customer" / "sql" / "003_manual_decisions_export_undo.sql",
    LIBS / "identity" / "sql" / "006_audit_credentials_revocation.sql",
    LIBS / "policy" / "sql" / "002_operation_policy.sql",
    LIBS / "execution" / "sql" / "002_operation.sql",
    LIBS / "approval" / "sql" / "002_operation_approval.sql",
    LIBS / "workflow" / "sql" / "001_workflow.sql",
    LIBS / "retention" / "sql" / "001_retention.sql",
    LIBS / "knowledge" / "sql" / "004_language.sql",
    LIBS / "ai-runtime" / "sql" / "011_two_person_publication.sql",
    LIBS / "ai-runtime" / "sql" / "012_media_cache_summaries.sql",
    LIBS / "agent-runtime" / "sql" / "004_pause_resume_two_person.sql",
    LIBS / "retention" / "sql" / "002_derived.sql",
    LIBS / "evaluation" / "sql" / "001_evaluation.sql",
    LIBS / "evaluation" / "sql" / "002_review_monitoring_retention.sql",
    LIBS / "evaluation" / "sql" / "003_publication_link.sql",
    LIBS / "policy" / "sql" / "003_decision_policy.sql",
    LIBS / "evaluation" / "sql" / "004_policy_decision_capability.sql",
    LIBS / "policy" / "sql" / "004_decision_operations.sql",
    LIBS / "authorization" / "sql" / "001_authorization_control.sql",
    LIBS / "workflow" / "sql" / "002_durable_orchestration.sql",
    LIBS / "workflow" / "sql" / "003_branching_events_moves.sql",
    LIBS / "execution" / "sql" / "003_verification_gateway.sql",
]
